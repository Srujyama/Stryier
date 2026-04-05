(function() {
  'use strict';

  var script = document.currentScript;
  var chatbotId = script && script.getAttribute('data-chatbot-id');
  if (!chatbotId) return;

  var API = 'https://stryda.ai/api/embed/' + chatbotId;
  var sessionId = localStorage.getItem('stryda_sid_' + chatbotId) || ('s_' + Math.random().toString(36).slice(2));
  localStorage.setItem('stryda_sid_' + chatbotId, sessionId);

  var config = { name: 'Assistant', welcome_message: 'Hi! How can I help?', primary_color: '#7C3AED', position: 'bottom-right', placeholder_text: 'Type a message...' };
  var open = false;
  var messages = [];
  var loading = false;

  // Fetch config
  fetch(API).then(function(r) { return r.json(); }).then(function(d) {
    Object.assign(config, d);
    render();
  }).catch(function() { render(); });

  // Create container
  var host = document.createElement('div');
  host.id = 'stryda-chat-widget';
  document.body.appendChild(host);

  function render() {
    var pos = config.position === 'bottom-left' ? 'left:20px' : 'right:20px';
    var c = config.primary_color;

    host.innerHTML = '';

    // Styles
    var style = document.createElement('style');
    style.textContent = [
      '#stryda-chat-widget{position:fixed;bottom:20px;' + pos + ';z-index:99999;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}',
      '.stryda-btn{width:56px;height:56px;border-radius:16px;background:' + c + ';border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 20px rgba(0,0,0,0.15);transition:transform 0.2s}',
      '.stryda-btn:hover{transform:scale(1.05)}',
      '.stryda-btn svg{width:24px;height:24px;fill:white}',
      '.stryda-panel{width:380px;height:520px;background:#fff;border-radius:16px;box-shadow:0 8px 40px rgba(0,0,0,0.15);display:flex;flex-direction:column;overflow:hidden;border:1px solid #e5e7eb}',
      '.stryda-header{padding:16px;background:' + c + ';color:white;display:flex;align-items:center;gap:10px}',
      '.stryda-header-name{font-weight:600;font-size:15px}',
      '.stryda-header-close{margin-left:auto;background:none;border:none;color:white;cursor:pointer;font-size:18px;opacity:0.7}',
      '.stryda-header-close:hover{opacity:1}',
      '.stryda-avatar{width:36px;height:36px;border-radius:10px;background:rgba(255,255,255,0.2);display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700}',
      '.stryda-messages{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px}',
      '.stryda-msg{max-width:85%;padding:10px 14px;border-radius:12px;font-size:14px;line-height:1.5;word-wrap:break-word}',
      '.stryda-msg-bot{background:#f3f4f6;color:#1f2937;align-self:flex-start;border-bottom-left-radius:4px}',
      '.stryda-msg-user{background:' + c + ';color:white;align-self:flex-end;border-bottom-right-radius:4px}',
      '.stryda-msg-typing{background:#f3f4f6;color:#9ca3af;align-self:flex-start;font-style:italic;font-size:13px}',
      '.stryda-input-wrap{padding:12px;border-top:1px solid #e5e7eb;display:flex;gap:8px}',
      '.stryda-input{flex:1;border:1px solid #d1d5db;border-radius:10px;padding:10px 14px;font-size:14px;outline:none;font-family:inherit}',
      '.stryda-input:focus{border-color:' + c + ';box-shadow:0 0 0 2px ' + c + '20}',
      '.stryda-send{background:' + c + ';border:none;border-radius:10px;width:40px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:opacity 0.2s}',
      '.stryda-send:hover{opacity:0.85}',
      '.stryda-send:disabled{opacity:0.4;cursor:not-allowed}',
      '.stryda-send svg{width:18px;height:18px;fill:white}',
      '.stryda-powered{text-align:center;padding:6px;font-size:10px;color:#9ca3af}',
      '.stryda-powered a{color:#6b7280;text-decoration:none}',
    ].join('\n');
    host.appendChild(style);

    if (!open) {
      // Floating button
      var btn = document.createElement('button');
      btn.className = 'stryda-btn';
      btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
      btn.onclick = function() { open = true; render(); };
      host.appendChild(btn);
      return;
    }

    // Chat panel
    var panel = document.createElement('div');
    panel.className = 'stryda-panel';

    // Header
    var header = document.createElement('div');
    header.className = 'stryda-header';
    var avatar = document.createElement('div');
    avatar.className = 'stryda-avatar';
    avatar.textContent = config.name.charAt(0);
    header.appendChild(avatar);
    var name = document.createElement('span');
    name.className = 'stryda-header-name';
    name.textContent = config.name;
    header.appendChild(name);
    var close = document.createElement('button');
    close.className = 'stryda-header-close';
    close.innerHTML = '&times;';
    close.onclick = function() { open = false; render(); };
    header.appendChild(close);
    panel.appendChild(header);

    // Messages
    var msgsEl = document.createElement('div');
    msgsEl.className = 'stryda-messages';

    if (messages.length === 0 && config.welcome_message) {
      var welcome = document.createElement('div');
      welcome.className = 'stryda-msg stryda-msg-bot';
      welcome.textContent = config.welcome_message;
      msgsEl.appendChild(welcome);
    }

    messages.forEach(function(m) {
      var el = document.createElement('div');
      el.className = 'stryda-msg ' + (m.role === 'user' ? 'stryda-msg-user' : 'stryda-msg-bot');
      el.textContent = m.content;
      msgsEl.appendChild(el);
    });

    if (loading) {
      var typing = document.createElement('div');
      typing.className = 'stryda-msg stryda-msg-typing';
      typing.textContent = 'Thinking...';
      msgsEl.appendChild(typing);
    }

    panel.appendChild(msgsEl);

    // Input
    var inputWrap = document.createElement('div');
    inputWrap.className = 'stryda-input-wrap';
    var input = document.createElement('input');
    input.className = 'stryda-input';
    input.placeholder = config.placeholder_text;
    input.disabled = loading;
    var sendBtn = document.createElement('button');
    sendBtn.className = 'stryda-send';
    sendBtn.disabled = loading;
    sendBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/></svg>';

    function sendMessage() {
      var text = input.value.trim();
      if (!text || loading) return;
      messages.push({ role: 'user', content: text });
      loading = true;
      render();

      fetch(API + '/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, session_id: sessionId })
      })
      .then(function(r) { return r.json(); })
      .then(function(d) {
        messages.push({ role: 'assistant', content: d.response || 'Sorry, I could not respond.' });
        loading = false;
        render();
        setTimeout(function() { msgsEl.scrollTop = msgsEl.scrollHeight; }, 50);
      })
      .catch(function() {
        messages.push({ role: 'assistant', content: 'Sorry, something went wrong. Please try again.' });
        loading = false;
        render();
      });
    }

    input.onkeydown = function(e) { if (e.key === 'Enter') sendMessage(); };
    sendBtn.onclick = sendMessage;
    inputWrap.appendChild(input);
    inputWrap.appendChild(sendBtn);
    panel.appendChild(inputWrap);

    // Powered by
    var powered = document.createElement('div');
    powered.className = 'stryda-powered';
    powered.innerHTML = 'Powered by <a href="https://stryda.ai" target="_blank">Stryda</a>';
    panel.appendChild(powered);

    host.appendChild(panel);

    // Focus input and scroll to bottom
    setTimeout(function() {
      input.focus();
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }, 100);
  }
})();
