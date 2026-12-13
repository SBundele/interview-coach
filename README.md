# AI Interview Coach

Practice technical interview topics with an AI interviewer. Choose a topic and
difficulty, answer questions one at a time, and get a report you can use to plan
what to study next.

## What it does

- Builds a practice interview around a topic you choose (1–80 characters).
- Offers Easy, Medium, and Hard difficulty levels.
- Asks one question at a time and gives brief feedback after each answer.
- Ends after at most six questions, then provides a score, verdict, strengths,
  areas to improve, and topics to revisit.
- Shows clear messages when the model service is unavailable, a report cannot
  be parsed, or a server restart has ended an interview.

The report is AI-generated practice feedback, not a formal assessment. Use it
to find knowledge gaps, practise explaining concepts out loud, and decide what
to review before an interview.

## How it works

The browser serves a plain HTML, CSS, and JavaScript frontend. It sends
same-origin requests to a FastAPI backend, which validates the topic and
difficulty, keeps the interview session in memory, and calls a Groq
OpenAI-compatible chat completions endpoint. The interviewer prompt guides
questioning and feedback; a separate prompt asks the model for the final JSON
report.

The API key is used only by the backend. Model output and interview answers are
rendered as text, not HTML.

Interview sessions are stored in server memory, so they do not survive a server
restart. The server enforces the six-question maximum.

## Run locally

You need Python 3.11 or newer and an API key for a model provider compatible
with the configured chat completions endpoint.

From the repository root, create and activate a virtual environment:

```shell
python -m venv backend/.venv
```

Activate it:

```powershell
# Windows PowerShell
backend\.venv\Scripts\Activate.ps1
```

```shell
# macOS or Linux
source backend/.venv/bin/activate
```

Install the backend dependencies:

```shell
python -m pip install -r backend/requirements.txt
```

Copy the example environment file, then edit `backend/.env` and set your
provider's API key, base URL, and model name. The example file contains the
variable names and sample Groq settings.

```powershell
# Windows PowerShell
Copy-Item backend\.env.example backend\.env
```

```shell
# macOS or Linux
cp backend/.env.example backend/.env
```

Keep your real key in `backend/.env` or your deployment's environment
variables. Do not commit it; `.env` files are ignored by Git.

Start the app from the backend directory:

```shell
cd backend
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) to use the app. The API
health check is at [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health).

## API routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Check that the service is running. |
| `POST` | `/api/start` | Start an interview with a topic and difficulty. |
| `POST` | `/api/answer` | Submit an answer and receive feedback and the next question. |
| `POST` | `/api/report` | Get the report after the interview is finished. |

Interactive API documentation is available at `/docs` while the server is
running.

## Deploy to Render

The repository includes a root-level `render.yaml` for a single Render web
service. In Render, create a Blueprint from this GitHub repository and provide
`LLM_API_KEY` when prompted. The blueprint configures `LLM_BASE_URL`,
`LLM_MODEL`, the backend startup command, and `/api/health` as the health check.

## Project layout

```text
backend/   FastAPI routes, model integration, and prompts
frontend/  Single-page interview app
mockups/   Original static screen mockups
SPEC.md    Product requirements
render.yaml Render web service configuration
```
