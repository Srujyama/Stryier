# Stryda Demo Applications

Three working demo apps that use the Stryda API. Each one demonstrates a different product.

## Setup

```bash
pip3 install requests flask
```

Get a Firebase token (runs automatically):
```bash
TOKEN=$(python3 tests/get_token.py)
```

## Demo 1: AI Content Pipeline (Workflows)
A CLI tool that takes a blog topic, runs it through a Stryda workflow, and outputs a structured article.

```bash
python3 demos/content_pipeline.py --token $TOKEN
```

## Demo 2: Customer Support Bot (Chatbots)
A Flask web app with an embedded Stryda chatbot. Open in browser.

```bash
python3 demos/support_bot_app.py --token $TOKEN
```

## Demo 3: Research Agent CLI (Agents)
A CLI that asks a Stryda agent to research a topic and returns a structured report.

```bash
python3 demos/research_agent.py --token $TOKEN
```
