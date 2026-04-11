import json
import re
import uuid
from datetime import datetime, timezone, timedelta
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from sqlalchemy import select, func, cast, Date
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Chatbot, ChatbotConversation, ChatbotFeedback, ChatbotModerationLog, UserProviderKey, new_id
from auth import get_current_user
from ai_service import call_ai
from moderation import moderate_message

# ── Authenticated chatbot management routes ──

router = APIRouter(prefix="/api/chatbots", tags=["chatbots"])


@router.post("/generate")
async def generate_chatbot(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """AI generates a chatbot configuration from a description."""
    from engine import _get_user_provider_key
    description = req.get("description", "").strip()
    if not description:
        raise HTTPException(status_code=400, detail="Description is required")

    user_api_key = await _get_user_provider_key(user.id, "claude-sonnet-4-20250514", db)

    system_prompt = """Generate a chatbot configuration as JSON:
{"name": "...", "instructions": "detailed system prompt for the chatbot", "welcome_message": "greeting message", "model": "claude-sonnet-4-20250514"}
Return ONLY valid JSON."""

    result = await call_ai(system_prompt=system_prompt, user_message=f"Create a chatbot for: {description}", model="claude-sonnet-4-20250514", max_tokens=1000, user_api_key=user_api_key)

    # Parse JSON from response
    text = result["text"].strip()
    if "```json" in text: text = text.split("```json")[1].split("```")[0].strip()
    elif "```" in text: text = text.split("```")[1].split("```")[0].strip()
    return json.loads(text)


@router.get("")
async def list_chatbots(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Chatbot)
        .where(Chatbot.user_id == user.id)
        .order_by(Chatbot.updated_at.desc())
    )
    chatbots = result.scalars().all()
    out = []
    for cb in chatbots:
        # Get conversation count
        count_result = await db.execute(
            select(func.count()).select_from(ChatbotConversation).where(
                ChatbotConversation.chatbot_id == cb.id
            )
        )
        conv_count = count_result.scalar() or 0
        out.append({
            "id": cb.id,
            "name": cb.name,
            "model": cb.model,
            "is_active": cb.is_active,
            "embed_id": cb.embed_id,
            "primary_color": cb.primary_color,
            "position": cb.position,
            "welcome_message": cb.welcome_message,
            "conversation_count": conv_count,
            "created_at": cb.created_at.isoformat() if cb.created_at else None,
            "updated_at": cb.updated_at.isoformat() if cb.updated_at else None,
        })
    return out


@router.post("")
async def create_chatbot(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cb = Chatbot(
        user_id=user.id,
        name=req.get("name", "My Chatbot"),
        instructions=req.get("instructions", "You are a helpful assistant."),
        model=req.get("model", "claude-sonnet-4-20250514"),
        welcome_message=req.get("welcome_message", "Hi! How can I help you today?"),
        placeholder_text=req.get("placeholder_text", "Type a message..."),
        primary_color=req.get("primary_color", "#7C3AED"),
        position=req.get("position", "bottom-right"),
        avatar_url=req.get("avatar_url", ""),
        knowledge_text=req.get("knowledge_text", ""),
        knowledge_urls=req.get("knowledge_urls", []),
        max_tokens=req.get("max_tokens", 1024),
        temperature=req.get("temperature", 0.7),
        connected_integrations=req.get("connected_integrations", []),
        is_active=req.get("is_active", True),
    )
    db.add(cb)
    await db.commit()
    await db.refresh(cb)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="created", resource_type="chatbot", resource_id=cb.id, resource_name=cb.name)
        await db.commit()
    except Exception:
        pass

    return _chatbot_to_dict(cb)


@router.get("/{chatbot_id}")
async def get_chatbot(
    chatbot_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    count_result = await db.execute(
        select(func.count()).select_from(ChatbotConversation).where(
            ChatbotConversation.chatbot_id == cb.id
        )
    )
    conv_count = count_result.scalar() or 0
    data = _chatbot_to_dict(cb)
    data["conversation_count"] = conv_count
    return data


@router.get("/{chatbot_id}/export")
async def export_chatbot_endpoint(
    chatbot_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export a chatbot in Stryda open format."""
    from export_engine import export_chatbot

    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    return export_chatbot(cb)


@router.put("/{chatbot_id}")
async def update_chatbot(
    chatbot_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    allowed_fields = [
        "name", "instructions", "model", "welcome_message", "placeholder_text",
        "primary_color", "position", "avatar_url", "knowledge_text", "knowledge_urls",
        "max_tokens", "temperature", "connected_integrations", "is_active",
        "log_retention_days", "moderation_enabled", "moderation_config",
        "feedback_enabled", "escalation_config",
    ]
    for field in allowed_fields:
        if field in req:
            setattr(cb, field, req[field])

    await db.commit()
    await db.refresh(cb)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="updated", resource_type="chatbot", resource_id=cb.id, resource_name=cb.name)
        await db.commit()
    except Exception:
        pass

    return _chatbot_to_dict(cb)


@router.delete("/{chatbot_id}")
async def delete_chatbot(
    chatbot_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    cb_name = cb.name
    cb_id = cb.id
    db.delete(cb)
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="deleted", resource_type="chatbot", resource_id=cb_id, resource_name=cb_name)
        await db.commit()
    except Exception:
        pass

    return {"message": "Deleted"}


@router.get("/{chatbot_id}/conversations")
async def list_conversations(
    chatbot_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    search: str = Query("", description="Search messages text"),
    status: str = Query("", description="Filter by status: active, escalated, closed"),
):
    # Verify ownership
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Chatbot not found")

    query = select(ChatbotConversation).where(ChatbotConversation.chatbot_id == chatbot_id)
    if status:
        query = query.where(ChatbotConversation.status == status)
    query = query.order_by(ChatbotConversation.updated_at.desc()).limit(limit).offset(offset)

    result = await db.execute(query)
    convs = result.scalars().all()

    # Client-side search on messages JSON (SQLite JSON support is limited)
    if search:
        search_lower = search.lower()
        filtered = []
        for c in convs:
            msgs = c.messages or []
            if any(search_lower in (m.get("content", "")).lower() for m in msgs):
                filtered.append(c)
        convs = filtered

    return [
        {
            "id": c.id,
            "session_id": c.session_id,
            "messages": c.messages,
            "visitor_info": c.visitor_info,
            "status": c.status,
            "total_tokens": c.total_tokens,
            "total_cost": c.total_cost,
            "created_at": c.created_at.isoformat() if c.created_at else None,
            "updated_at": c.updated_at.isoformat() if c.updated_at else None,
        }
        for c in convs
    ]


@router.post("/{chatbot_id}/test")
async def test_chatbot(
    chatbot_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Test a chatbot by sending a message and getting an AI response."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    message = req.get("message", "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="Message is required")

    # Build system prompt
    system_prompt = cb.instructions or "You are a helpful assistant."
    if cb.knowledge_text:
        system_prompt += "\n\nKnowledge base:\n" + cb.knowledge_text

    # Use user's own API key if available
    from engine import _get_user_provider_key
    user_api_key = await _get_user_provider_key(user.id, cb.model, db)

    try:
        result = await call_ai(
            system_prompt=system_prompt,
            user_message=message,
            model=cb.model,
            max_tokens=cb.max_tokens,
            temperature=cb.temperature,
            user_api_key=user_api_key,
        )
        return {
            "response": result["text"],
            "model": result["model"],
            "input_tokens": result["input_tokens"],
            "output_tokens": result["output_tokens"],
            "cost": result["cost"],
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI call failed: {str(e)}")


@router.post("/{chatbot_id}/scrape-url")
async def scrape_url_for_knowledge(
    chatbot_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Scrape a URL and append the text content to the chatbot's knowledge base."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    url = (req.get("url") or "").strip()
    if not url:
        raise HTTPException(status_code=400, detail="URL is required")

    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            html = resp.text
    except httpx.HTTPError as e:
        raise HTTPException(status_code=400, detail=f"Failed to fetch URL: {str(e)}")

    # Strip HTML tags and limit to 50,000 chars
    text = re.sub(r'<[^>]+>', '', html)
    text = re.sub(r'\s+', ' ', text).strip()
    text = text[:50000]

    # Append to existing knowledge
    existing = cb.knowledge_text or ""
    separator = "\n\n---\n\n" if existing else ""
    cb.knowledge_text = existing + separator + f"[Source: {url}]\n{text}"

    await db.commit()
    await db.refresh(cb)
    return {
        "message": "URL scraped successfully",
        "chars_added": len(text),
        "total_knowledge_length": len(cb.knowledge_text),
    }


@router.get("/{chatbot_id}/analytics")
async def get_chatbot_analytics(
    chatbot_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return analytics for a chatbot: conversation counts, tokens, cost, etc."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    # Total conversations
    total_conv_result = await db.execute(
        select(func.count()).select_from(ChatbotConversation).where(
            ChatbotConversation.chatbot_id == cb.id
        )
    )
    total_conversations = total_conv_result.scalar() or 0

    # Total tokens and cost
    token_result = await db.execute(
        select(
            func.coalesce(func.sum(ChatbotConversation.total_tokens), 0),
            func.coalesce(func.sum(ChatbotConversation.total_cost), 0),
        ).where(ChatbotConversation.chatbot_id == cb.id)
    )
    row = token_result.one()
    total_tokens = int(row[0])
    total_cost = float(row[1])

    # Total messages (count items in the JSON messages arrays)
    all_convs_result = await db.execute(
        select(ChatbotConversation.messages).where(
            ChatbotConversation.chatbot_id == cb.id
        )
    )
    all_messages_lists = all_convs_result.scalars().all()
    total_messages = sum(len(msgs) for msgs in all_messages_lists if msgs)

    avg_messages = round(total_messages / total_conversations, 2) if total_conversations > 0 else 0

    # Conversations today
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    today_result = await db.execute(
        select(func.count()).select_from(ChatbotConversation).where(
            ChatbotConversation.chatbot_id == cb.id,
            ChatbotConversation.created_at >= today_start,
        )
    )
    conversations_today = today_result.scalar() or 0

    # Average feedback rating
    avg_rating_result = await db.execute(
        select(func.avg(ChatbotFeedback.rating)).where(
            ChatbotFeedback.chatbot_id == cb.id
        )
    )
    avg_rating = avg_rating_result.scalar()
    avg_rating = round(float(avg_rating), 2) if avg_rating else None

    # Moderation flags count
    mod_count_result = await db.execute(
        select(func.count()).select_from(ChatbotModerationLog).where(
            ChatbotModerationLog.chatbot_id == cb.id
        )
    )
    moderation_flags = mod_count_result.scalar() or 0

    # Escalation count
    escalation_result = await db.execute(
        select(func.count()).select_from(ChatbotConversation).where(
            ChatbotConversation.chatbot_id == cb.id,
            ChatbotConversation.status == "escalated",
        )
    )
    escalation_count = escalation_result.scalar() or 0

    return {
        "total_conversations": total_conversations,
        "total_messages": total_messages,
        "total_tokens": total_tokens,
        "total_cost": round(total_cost, 6),
        "avg_messages_per_conversation": avg_messages,
        "conversations_today": conversations_today,
        "avg_rating": avg_rating,
        "moderation_flags": moderation_flags,
        "escalation_count": escalation_count,
    }


# ── Public embed routes (no auth) ──

embed_router = APIRouter(prefix="/api/embed", tags=["embed"])


@embed_router.get("/{embed_id}")
async def get_embed_config(
    embed_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Return public chatbot config for the embed widget. No sensitive data exposed."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.embed_id == embed_id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")
    if not cb.is_active:
        raise HTTPException(status_code=403, detail="Chatbot is inactive")

    return {
        "name": cb.name,
        "welcome_message": cb.welcome_message,
        "primary_color": cb.primary_color,
        "position": cb.position,
        "placeholder_text": cb.placeholder_text,
        "avatar_url": cb.avatar_url,
    }


@embed_router.get("/{embed_id}/page", response_class=HTMLResponse)
async def get_embed_page(
    embed_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Return a full standalone HTML page rendering the chatbot widget.

    This serves as a public shareable link -- anyone with the URL can
    interact with the chatbot without embedding it on their own site.
    """
    result = await db.execute(
        select(Chatbot).where(Chatbot.embed_id == embed_id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")
    if not cb.is_active:
        raise HTTPException(status_code=403, detail="Chatbot is inactive")

    primary_color = cb.primary_color or "#7C3AED"
    name = cb.name or "Chatbot"
    welcome = cb.welcome_message or "Hi! How can I help you today?"
    placeholder = cb.placeholder_text or "Type a message..."
    avatar_url = cb.avatar_url or ""

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{name}</title>
    <style>
        * {{ margin: 0; padding: 0; box-sizing: border-box; }}
        body {{
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: #f3f4f6;
            display: flex;
            flex-direction: column;
            height: 100vh;
        }}
        .chat-header {{
            background: {primary_color};
            color: white;
            padding: 16px 24px;
            font-size: 18px;
            font-weight: 600;
            display: flex;
            align-items: center;
            gap: 12px;
        }}
        .chat-header .avatar {{
            width: 36px;
            height: 36px;
            border-radius: 50%;
            background: rgba(255,255,255,0.2);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 18px;
        }}
        .chat-header .avatar img {{
            width: 100%;
            height: 100%;
            border-radius: 50%;
            object-fit: cover;
        }}
        .chat-messages {{
            flex: 1;
            overflow-y: auto;
            padding: 24px;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }}
        .message {{
            max-width: 75%;
            padding: 12px 16px;
            border-radius: 16px;
            line-height: 1.5;
            font-size: 14px;
        }}
        .message.bot {{
            background: white;
            align-self: flex-start;
            border-bottom-left-radius: 4px;
            box-shadow: 0 1px 2px rgba(0,0,0,0.1);
        }}
        .message.user {{
            background: {primary_color};
            color: white;
            align-self: flex-end;
            border-bottom-right-radius: 4px;
        }}
        .chat-input {{
            display: flex;
            padding: 16px 24px;
            background: white;
            border-top: 1px solid #e5e7eb;
            gap: 12px;
        }}
        .chat-input input {{
            flex: 1;
            border: 1px solid #d1d5db;
            border-radius: 24px;
            padding: 12px 20px;
            font-size: 14px;
            outline: none;
        }}
        .chat-input input:focus {{
            border-color: {primary_color};
        }}
        .chat-input button {{
            background: {primary_color};
            color: white;
            border: none;
            border-radius: 24px;
            padding: 12px 24px;
            font-size: 14px;
            cursor: pointer;
            font-weight: 500;
        }}
        .chat-input button:disabled {{
            opacity: 0.5;
            cursor: not-allowed;
        }}
        .typing {{ opacity: 0.6; font-style: italic; }}
    </style>
</head>
<body>
    <div class="chat-header">
        <div class="avatar">
            {"<img src='" + avatar_url + "' />" if avatar_url else name[0].upper()}
        </div>
        {name}
    </div>
    <div class="chat-messages" id="messages">
        <div class="message bot">{welcome}</div>
    </div>
    <div class="chat-input">
        <input type="text" id="input" placeholder="{placeholder}"
               onkeydown="if(event.key==='Enter')sendMessage()" />
        <button id="sendBtn" onclick="sendMessage()">Send</button>
    </div>
    <script>
        const EMBED_ID = "{embed_id}";
        let sessionId = null;
        const messagesEl = document.getElementById("messages");
        const inputEl = document.getElementById("input");
        const sendBtn = document.getElementById("sendBtn");

        async function sendMessage() {{
            const text = inputEl.value.trim();
            if (!text) return;
            inputEl.value = "";
            sendBtn.disabled = true;

            appendMessage(text, "user");
            const typingEl = appendMessage("Thinking...", "bot typing");

            try {{
                const resp = await fetch("/api/embed/" + EMBED_ID + "/chat", {{
                    method: "POST",
                    headers: {{ "Content-Type": "application/json" }},
                    body: JSON.stringify({{ message: text, session_id: sessionId }}),
                }});
                const data = await resp.json();
                if (data.session_id) sessionId = data.session_id;
                typingEl.remove();
                appendMessage(data.response || "Sorry, something went wrong.", "bot");
            }} catch (e) {{
                typingEl.remove();
                appendMessage("Error: could not reach the server.", "bot");
            }}
            sendBtn.disabled = false;
            inputEl.focus();
        }}

        function appendMessage(text, cls) {{
            const div = document.createElement("div");
            div.className = "message " + cls;
            div.textContent = text;
            messagesEl.appendChild(div);
            messagesEl.scrollTop = messagesEl.scrollHeight;
            return div;
        }}
    </script>
</body>
</html>"""
    return HTMLResponse(content=html)


@embed_router.post("/{embed_id}/chat")
async def embed_chat(
    embed_id: str,
    req: dict,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Public chat endpoint for embedded chatbot widget."""
    # Rate limit by IP using Upstash Redis
    try:
        from redis_service import rate_limit
        client_ip = request.client.host if request.client else "unknown"
        allowed = await rate_limit(f"embed:{embed_id}:{client_ip}", limit=30, window=60)
        if not allowed:
            raise HTTPException(status_code=429, detail="Rate limited. Please wait a moment.")
    except HTTPException:
        raise
    except Exception:
        pass  # Redis not configured — allow all

    # 1. Look up chatbot by embed_id, ensure is_active
    result = await db.execute(
        select(Chatbot).where(Chatbot.embed_id == embed_id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")
    if not cb.is_active:
        raise HTTPException(status_code=403, detail="Chatbot is inactive")

    message = (req.get("message") or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="Message is required")

    session_id = req.get("session_id") or str(uuid.uuid4())

    # 2. Find or create conversation by session_id
    conv_result = await db.execute(
        select(ChatbotConversation).where(
            ChatbotConversation.chatbot_id == cb.id,
            ChatbotConversation.session_id == session_id,
        )
    )
    conversation = conv_result.scalar_one_or_none()
    if not conversation:
        conversation = ChatbotConversation(
            chatbot_id=cb.id,
            session_id=session_id,
            messages=[],
        )
        db.add(conversation)
        await db.flush()

    # 3. Build messages list from conversation history
    history = conversation.messages or []

    # 4. Build system prompt
    system_prompt = cb.instructions or "You are a helpful assistant."
    if cb.knowledge_text:
        system_prompt += "\n\nKnowledge base:\n" + cb.knowledge_text

    # Build a combined user message with conversation context
    # (call_ai takes a single user_message, so we embed history in it)
    if history:
        context_parts = []
        for msg in history:
            role = msg.get("role", "user")
            content = msg.get("content", "")
            context_parts.append(f"{role}: {content}")
        context_parts.append(f"user: {message}")
        full_user_message = "\n".join(context_parts)
    else:
        full_user_message = message

    # 5. Moderate inbound user message
    if cb.moderation_enabled and cb.moderation_config:
        mod_result = moderate_message(message, cb.moderation_config)
        if not mod_result.passed:
            # Log moderation violations
            for v in mod_result.violations:
                log_entry = ChatbotModerationLog(
                    conversation_id=conversation.id,
                    chatbot_id=cb.id,
                    message_text=message[:500],
                    direction="inbound",
                    violation_type=v["type"],
                    action_taken="blocked",
                    confidence=v.get("confidence", 1.0),
                )
                db.add(log_entry)
            await db.commit()
            return {
                "response": "I'm sorry, but I can't process that message. Please rephrase your question.",
                "session_id": session_id,
                "moderated": True,
            }
        if mod_result.should_escalate:
            conversation.status = "escalated"
            await db.flush()

    # 6. Get the chatbot owner's API key (BYOK) if available
    user_api_key = None
    try:
        provider = "anthropic" if cb.model.startswith("claude") else "openai"
        key_result = await db.execute(
            select(UserProviderKey).where(
                UserProviderKey.user_id == cb.user_id,
                UserProviderKey.provider == provider,
                UserProviderKey.is_valid == True,
            )
        )
        provider_key = key_result.scalar_one_or_none()
        if provider_key:
            from encryption import decrypt_value
            user_api_key = decrypt_value(provider_key.encrypted_key)
    except Exception:
        pass  # Fall back to platform key

    # 7. Call AI
    try:
        ai_result = await call_ai(
            system_prompt=system_prompt,
            user_message=full_user_message,
            model=cb.model,
            max_tokens=cb.max_tokens,
            temperature=cb.temperature,
            user_api_key=user_api_key,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI call failed: {str(e)}")

    assistant_text = ai_result["text"]

    # 8. Moderate outbound AI response
    if cb.moderation_enabled and cb.moderation_config:
        out_mod = moderate_message(assistant_text, cb.moderation_config)
        if not out_mod.passed:
            # Log and redact the response
            for v in out_mod.violations:
                log_entry = ChatbotModerationLog(
                    conversation_id=conversation.id,
                    chatbot_id=cb.id,
                    message_text=assistant_text[:500],
                    direction="outbound",
                    violation_type=v["type"],
                    action_taken="redacted",
                    confidence=v.get("confidence", 1.0),
                )
                db.add(log_entry)
            assistant_text = out_mod.redacted_text
        if out_mod.should_escalate and conversation.status != "escalated":
            conversation.status = "escalated"

    # 9. Append user message + assistant response to conversation messages
    updated_messages = list(history)
    updated_messages.append({"role": "user", "content": message})
    updated_messages.append({"role": "assistant", "content": assistant_text})
    conversation.messages = updated_messages

    # 10. Update conversation tokens/cost
    conversation.total_tokens = (conversation.total_tokens or 0) + ai_result.get("input_tokens", 0) + ai_result.get("output_tokens", 0)
    conversation.total_cost = round((conversation.total_cost or 0) + ai_result.get("cost", 0), 6)

    await db.commit()

    return {
        "response": assistant_text,
        "session_id": session_id,
    }


# ── Governance endpoints ──


@router.get("/{chatbot_id}/feedback")
async def list_feedback(
    chatbot_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List feedback entries for a chatbot."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Chatbot not found")

    result = await db.execute(
        select(ChatbotFeedback)
        .where(ChatbotFeedback.chatbot_id == chatbot_id)
        .order_by(ChatbotFeedback.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    entries = result.scalars().all()
    return [
        {
            "id": f.id,
            "conversation_id": f.conversation_id,
            "rating": f.rating,
            "comment": f.comment,
            "message_index": f.message_index,
            "created_at": f.created_at.isoformat() if f.created_at else None,
        }
        for f in entries
    ]


@router.get("/{chatbot_id}/moderation-logs")
async def list_moderation_logs(
    chatbot_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List moderation log entries for a chatbot."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Chatbot not found")

    result = await db.execute(
        select(ChatbotModerationLog)
        .where(ChatbotModerationLog.chatbot_id == chatbot_id)
        .order_by(ChatbotModerationLog.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    entries = result.scalars().all()
    return [
        {
            "id": e.id,
            "conversation_id": e.conversation_id,
            "message_text": e.message_text,
            "direction": e.direction,
            "violation_type": e.violation_type,
            "action_taken": e.action_taken,
            "confidence": e.confidence,
            "created_at": e.created_at.isoformat() if e.created_at else None,
        }
        for e in entries
    ]


@router.put("/{chatbot_id}/moderation")
async def update_moderation(
    chatbot_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update moderation settings for a chatbot."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    if "moderation_enabled" in req:
        cb.moderation_enabled = bool(req["moderation_enabled"])
    if "moderation_config" in req:
        cb.moderation_config = req["moderation_config"]

    await db.commit()
    await db.refresh(cb)
    return {
        "moderation_enabled": cb.moderation_enabled,
        "moderation_config": cb.moderation_config,
    }


@router.put("/{chatbot_id}/escalation")
async def update_escalation(
    chatbot_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update escalation config for a chatbot."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.id == chatbot_id, Chatbot.user_id == user.id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")

    if "escalation_config" in req:
        cb.escalation_config = req["escalation_config"]

    await db.commit()
    await db.refresh(cb)
    return {"escalation_config": cb.escalation_config}


# ── Public feedback endpoint ──


@embed_router.post("/{embed_id}/feedback")
async def submit_feedback(
    embed_id: str,
    req: dict,
    db: AsyncSession = Depends(get_db),
):
    """Public endpoint for visitors to submit feedback on chatbot responses."""
    result = await db.execute(
        select(Chatbot).where(Chatbot.embed_id == embed_id)
    )
    cb = result.scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Chatbot not found")
    if not cb.feedback_enabled:
        raise HTTPException(status_code=403, detail="Feedback is disabled for this chatbot")

    conversation_id = req.get("conversation_id", "").strip()
    if not conversation_id:
        raise HTTPException(status_code=400, detail="conversation_id is required")

    rating = req.get("rating")
    if not isinstance(rating, int) or rating < 1 or rating > 5:
        raise HTTPException(status_code=400, detail="rating must be an integer between 1 and 5")

    # Verify conversation belongs to this chatbot
    conv_result = await db.execute(
        select(ChatbotConversation).where(
            ChatbotConversation.id == conversation_id,
            ChatbotConversation.chatbot_id == cb.id,
        )
    )
    if not conv_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Conversation not found")

    feedback = ChatbotFeedback(
        conversation_id=conversation_id,
        chatbot_id=cb.id,
        rating=rating,
        comment=(req.get("comment") or "")[:1000],
        message_index=req.get("message_index", 0),
    )
    db.add(feedback)
    await db.commit()
    return {"id": feedback.id, "message": "Feedback submitted"}


# ── Helpers ──

def _chatbot_to_dict(cb: Chatbot) -> dict:
    return {
        "id": cb.id,
        "user_id": cb.user_id,
        "name": cb.name,
        "instructions": cb.instructions,
        "model": cb.model,
        "welcome_message": cb.welcome_message,
        "placeholder_text": cb.placeholder_text,
        "primary_color": cb.primary_color,
        "position": cb.position,
        "avatar_url": cb.avatar_url,
        "knowledge_text": cb.knowledge_text,
        "knowledge_urls": cb.knowledge_urls,
        "max_tokens": cb.max_tokens,
        "temperature": cb.temperature,
        "connected_integrations": cb.connected_integrations,
        "is_active": cb.is_active,
        "embed_id": cb.embed_id,
        "log_retention_days": cb.log_retention_days,
        "moderation_enabled": cb.moderation_enabled,
        "moderation_config": cb.moderation_config,
        "feedback_enabled": cb.feedback_enabled,
        "escalation_config": cb.escalation_config,
        "created_at": cb.created_at.isoformat() if cb.created_at else None,
        "updated_at": cb.updated_at.isoformat() if cb.updated_at else None,
    }
