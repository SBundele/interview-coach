import asyncio
import json
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from llm_service import LLMConfigurationError, LLMError, ModelBusyError, complete
from prompts import INTERVIEWER_PROMPT, REPORT_PROMPT

MAX_QUESTIONS = 6
MAX_ANSWER_LENGTH = 4000

app = FastAPI(title="AI Interview Coach API")
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

sessions: dict[str, dict[str, Any]] = {}
session_locks: dict[str, asyncio.Lock] = {}


class StartRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=80)
    difficulty: str

    @field_validator("topic")
    @classmethod
    def validate_topic(cls, value: str) -> str:
        value = value.strip()
        if not 1 <= len(value) <= 80:
            raise ValueError("Topic must be between 1 and 80 characters.")
        return value

    @field_validator("difficulty")
    @classmethod
    def validate_difficulty(cls, value: str) -> str:
        if value not in {"Easy", "Medium", "Hard"}:
            raise ValueError("Difficulty must be Easy, Medium, or Hard.")
        return value


class AnswerRequest(BaseModel):
    session_id: str = Field(min_length=1)
    answer: str = Field(min_length=1, max_length=MAX_ANSWER_LENGTH)

    @field_validator("answer")
    @classmethod
    def validate_answer(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Answer cannot be empty.")
        return value


class ReportRequest(BaseModel):
    session_id: str = Field(min_length=1)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    errors = exc.errors()
    message = errors[0]["msg"] if errors else "Check your request and try again."
    if message.startswith("Value error, "):
        message = message.removeprefix("Value error, ")
    if message == "Field required":
        message = "A required field is missing. Check your request and try again."
    return JSONResponse(status_code=422, content={"detail": message})


def _session_or_404(session_id: str) -> dict[str, Any]:
    session = sessions.get(session_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail=(
                "This interview is no longer available. The server may have "
                "restarted; please start a new interview."
            ),
        )
    return session


def _parse_model_json(raw_response: str, expected_keys: set[str]) -> dict[str, Any]:
    try:
        response = json.loads(raw_response)
    except (json.JSONDecodeError, TypeError) as exc:
        raise HTTPException(
            status_code=502,
            detail=(
                "The interviewer returned an unreadable response. Please try "
                "again; if the problem continues, start a new interview."
            ),
        ) from exc

    if not isinstance(response, dict) or not expected_keys.issubset(response):
        raise HTTPException(
            status_code=502,
            detail=(
                "The interviewer returned an incomplete response. Please try "
                "again; if the problem continues, start a new interview."
            ),
        )
    return response


def _model_error(exc: LLMError) -> HTTPException:
    if isinstance(exc, LLMConfigurationError):
        return HTTPException(
            status_code=503,
            detail=(
                "The interview service is not configured yet. Set LLM_API_KEY, "
                "LLM_BASE_URL, and LLM_MODEL in the server environment and try again."
            ),
        )
    if isinstance(exc, ModelBusyError):
        return HTTPException(
            status_code=503,
            detail="The interview service is busy right now. Please try again shortly.",
        )
    return HTTPException(
        status_code=502,
        detail="The interview service could not complete that request. Please try again.",
    )


async def _complete(messages: list[dict[str, str]]) -> str:
    try:
        return await asyncio.to_thread(complete, messages)
    except LLMError as exc:
        raise _model_error(exc) from exc


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/start")
async def start_interview(request: StartRequest) -> dict[str, Any]:
    messages = [
        {"role": "system", "content": INTERVIEWER_PROMPT},
        {
            "role": "user",
            "content": json.dumps(
                {
                    "action": "start",
                    "topic": request.topic,
                    "difficulty": request.difficulty,
                    "question_number": 1,
                    "maximum_questions": MAX_QUESTIONS,
                }
            ),
        },
    ]
    raw_response = await _complete(messages)
    response = _parse_model_json(raw_response, {"question"})
    question = response["question"]
    if not isinstance(question, str) or not question.strip():
        raise HTTPException(
            status_code=502,
            detail="The interviewer did not provide a question. Please try starting again.",
        )

    session_id = str(uuid.uuid4())
    sessions[session_id] = {
        "topic": request.topic,
        "difficulty": request.difficulty,
        "question_number": 1,
        "question": question.strip(),
        "finished": False,
        "messages": messages
        + [{"role": "assistant", "content": raw_response}],
        "report": None,
    }
    session_locks[session_id] = asyncio.Lock()
    return {
        "session_id": session_id,
        "question": question.strip(),
        "question_number": 1,
        "max_questions": MAX_QUESTIONS,
    }


@app.post("/api/answer")
async def answer_interview(request: AnswerRequest) -> dict[str, Any]:
    session = _session_or_404(request.session_id)
    lock = session_locks[request.session_id]
    async with lock:
        if session["finished"]:
            raise HTTPException(
                status_code=409,
                detail="This interview is already finished. Open your report or start a new interview.",
            )

        answered_question_number = session["question_number"]
        user_message = json.dumps(
            {
                "action": "answer",
                "topic": session["topic"],
                "difficulty": session["difficulty"],
                "question_number": answered_question_number,
                "maximum_questions": MAX_QUESTIONS,
                "question": session["question"],
                "answer": request.answer,
            }
        )
        messages = session["messages"] + [{"role": "user", "content": user_message}]
        raw_response = await _complete(messages)
        response = _parse_model_json(raw_response, {"feedback", "question", "finished"})

        feedback = response["feedback"]
        next_question = response["question"]
        model_finished = response["finished"]
        if (
            not isinstance(feedback, str)
            or not feedback.strip()
            or not isinstance(next_question, str)
            or not isinstance(model_finished, bool)
        ):
            raise HTTPException(
                status_code=502,
                detail=(
                    "The interviewer returned an incomplete response. Please "
                    "try sending your answer again."
                ),
            )

        finished = model_finished or answered_question_number >= MAX_QUESTIONS
        if not finished and not next_question.strip():
            raise HTTPException(
                status_code=502,
                detail=(
                    "The interviewer did not provide the next question. Please "
                    "try sending your answer again."
                ),
            )

        session["messages"] = messages + [{"role": "assistant", "content": raw_response}]
        session["finished"] = finished
        if not finished:
            session["question_number"] = answered_question_number + 1
            session["question"] = next_question.strip()

        return {
            "feedback": feedback.strip(),
            "question": next_question.strip() if not finished else "",
            "question_number": (
                answered_question_number if finished else answered_question_number + 1
            ),
            "finished": finished,
        }


def _validate_report(response: dict[str, Any]) -> dict[str, Any]:
    score = response.get("score")
    verdict = response.get("verdict")
    title = response.get("title")
    summary = response.get("summary")
    list_fields = ("strengths", "improvements", "topics")

    if type(score) is not int or not 0 <= score <= 100:
        raise ValueError("score must be an integer from 0 to 100")
    if not isinstance(verdict, str) or verdict.upper() not in {"PASS", "FAIL"}:
        raise ValueError("verdict must be PASS or FAIL")
    if not isinstance(title, str) or not title.strip():
        raise ValueError("title must be a non-empty string")
    if not isinstance(summary, str) or not summary.strip():
        raise ValueError("summary must be a non-empty string")

    report: dict[str, Any] = {
        "score": score,
        "verdict": verdict.upper(),
        "title": title.strip(),
        "summary": summary.strip(),
    }
    for field in list_fields:
        items = response.get(field)
        if not isinstance(items, list) or not items or any(
            not isinstance(item, str) or not item.strip() for item in items
        ):
            raise ValueError(f"{field} must be a list of non-empty strings")
        report[field] = [item.strip() for item in items]
    return report


@app.post("/api/report")
async def create_report(request: ReportRequest) -> dict[str, Any]:
    session = _session_or_404(request.session_id)
    lock = session_locks[request.session_id]
    async with lock:
        if not session["finished"]:
            raise HTTPException(
                status_code=409,
                detail="Finish the interview before requesting your report.",
            )
        if session["report"] is not None:
            return session["report"]

        messages = session["messages"] + [
            {"role": "user", "content": REPORT_PROMPT}
        ]
        raw_response = await _complete(messages)
        try:
            response = _parse_model_json(raw_response, {
                "score",
                "verdict",
                "title",
                "summary",
                "strengths",
                "improvements",
                "topics",
            })
            report = _validate_report(response)
        except (HTTPException, ValueError) as exc:
            raise HTTPException(
                status_code=502,
                detail=(
                    "We couldn’t create a valid report this time. Please try "
                    "again in a moment."
                ),
            ) from exc

        session["report"] = report
        return report


app.mount(
    "/",
    StaticFiles(
        directory=Path(__file__).resolve().parent.parent / "frontend",
        html=True,
    ),
    name="frontend",
)
