"use strict";

const screens = {
  setup: document.getElementById("setup-screen"),
  interview: document.getElementById("interview-screen"),
  finished: document.getElementById("finished-screen"),
  report: document.getElementById("report-screen")
};
const errorBanner = document.getElementById("error-banner");
const setupForm = document.getElementById("setup-form");
const startButton = setupForm.querySelector('button[type="submit"]');
const topicInput = document.getElementById("topic");
const topicCount = document.getElementById("topic-count");
const answerForm = document.getElementById("answer-form");
const answerInput = document.getElementById("answer");
const sendButton = document.getElementById("send-button");
const chatStream = document.getElementById("chat-stream");
const thinkingStatus = document.getElementById("thinking-status");
const questionCount = document.getElementById("question-count");
const progress = document.getElementById("question-progress");
const progressFill = document.getElementById("progress-fill");
const sessionTopic = document.getElementById("session-topic");
const sessionDifficulty = document.getElementById("session-difficulty");

let selectedTopic = "";
let selectedDifficulty = "Medium";
let sessionId = "";
let currentQuestionNumber = 0;
let maximumQuestions = 0;
let completedQuestionCount = 0;
let waitingForReply = false;

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function clearError() {
  errorBanner.textContent = "";
  errorBanner.hidden = true;
}

function showScreen(name) {
  Object.keys(screens).forEach(function (screenName) {
    screens[screenName].hidden = screenName !== name;
  });
  clearError();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function postJson(path, payload) {
  let response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch (error) {
    throw new Error("Couldn’t reach the interview service. Check your connection and try again.");
  }

  let result;
  try {
    result = await response.json();
  } catch (error) {
    throw new Error("The interview service returned an unreadable response. Please try again.");
  }

  if (!response.ok) {
    throw new Error(
      result && typeof result.detail === "string"
        ? result.detail
        : "The interview service couldn’t complete that request. Please try again."
    );
  }
  return result;
}

function createMessage(speaker, text) {
  const isCandidate = speaker === "You";
  const article = document.createElement("article");
  article.className = isCandidate ? "message candidate-message" : "message interviewer-message";

  if (!isCandidate) {
    const avatar = document.createElement("div");
    avatar.className = "avatar interviewer-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = "ic";
    article.appendChild(avatar);
  }

  const body = document.createElement("div");
  body.className = "message-body";
  const name = document.createElement("span");
  name.className = "message-name";
  name.textContent = speaker;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;
  body.appendChild(name);
  body.appendChild(bubble);
  article.appendChild(body);

  if (isCandidate) {
    const avatar = document.createElement("div");
    avatar.className = "avatar candidate-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = "S";
    article.appendChild(avatar);
  }

  chatStream.appendChild(article);
  article.scrollIntoView({ block: "nearest", behavior: "smooth" });
  return article;
}

function updateQuestionStatus(questionNumber) {
  currentQuestionNumber = questionNumber;
  questionCount.textContent = "Question " + questionNumber + " of " + maximumQuestions;
  progress.setAttribute("aria-valuemax", String(maximumQuestions));
  progress.setAttribute("aria-valuenow", String(questionNumber));
  progressFill.style.width = (questionNumber / maximumQuestions) * 100 + "%";
}

async function startInterview(event) {
  event.preventDefault();
  clearError();

  const topic = topicInput.value.trim();
  if (topic.length < 1 || topic.length > 80) {
    showError("Enter a topic between 1 and 80 characters to start your interview.");
    topicInput.focus();
    return;
  }

  const chosenDifficulty = setupForm.querySelector('input[name="difficulty"]:checked');
  if (!chosenDifficulty) {
    showError("Choose Easy, Medium, or Hard before starting your interview.");
    return;
  }

  startButton.disabled = true;
  try {
    const result = await postJson("/api/start", {
      topic: topic,
      difficulty: chosenDifficulty.value
    });
    if (
      !result ||
      typeof result !== "object" ||
      typeof result.session_id !== "string" ||
      typeof result.question !== "string" ||
      !result.question.trim() ||
      !Number.isInteger(result.question_number) ||
      !Number.isInteger(result.max_questions) ||
      result.question_number < 1 ||
      result.max_questions < result.question_number ||
      result.max_questions > 6
    ) {
      throw new Error("The interview service returned an incomplete start response. Please try again.");
    }

    selectedTopic = topic;
    selectedDifficulty = chosenDifficulty.value;
    sessionId = result.session_id;
    maximumQuestions = result.max_questions;
    completedQuestionCount = 0;
    waitingForReply = false;
    sessionTopic.textContent = selectedTopic;
    sessionDifficulty.textContent = selectedDifficulty;
    answerInput.value = "";
    sendButton.disabled = false;
    thinkingStatus.hidden = true;
    document.getElementById("final-feedback").textContent = "";
    while (chatStream.firstChild) {
      chatStream.removeChild(chatStream.firstChild);
    }

    updateQuestionStatus(result.question_number);
    createMessage("Interviewer", result.question);
    showScreen("interview");
    answerInput.focus();
  } catch (error) {
    showError(error.message);
  } finally {
    startButton.disabled = false;
  }
}

async function submitAnswer(event) {
  event.preventDefault();
  clearError();

  if (waitingForReply) {
    return;
  }

  const answer = answerInput.value.trim();
  if (!answer) {
    showError("Write an answer before sending it.");
    answerInput.focus();
    return;
  }

  const userMessage = createMessage("You", answer);
  answerInput.value = "";
  waitingForReply = true;
  sendButton.disabled = true;
  thinkingStatus.hidden = false;

  try {
    if (!sessionId) {
      throw new Error("This interview is no longer available. Please start a new interview.");
    }

    const reply = await postJson("/api/answer", {
      session_id: sessionId,
      answer: answer
    });
    if (
      !reply ||
      typeof reply !== "object" ||
      typeof reply.feedback !== "string" ||
      !reply.feedback.trim() ||
      typeof reply.finished !== "boolean" ||
      !Number.isInteger(reply.question_number) ||
      reply.question_number < 1 ||
      reply.question_number > maximumQuestions ||
      (reply.finished && reply.question_number !== currentQuestionNumber) ||
      (!reply.finished &&
        (typeof reply.question !== "string" ||
          !reply.question.trim() ||
          reply.question_number !== currentQuestionNumber + 1))
    ) {
      throw new Error("The interviewer returned an incomplete response. Please try sending your answer again.");
    }

    createMessage("Interviewer", reply.feedback);
    if (reply.finished) {
      completedQuestionCount = reply.question_number;
      document.getElementById("final-feedback").textContent = reply.feedback;
      showScreen("finished");
    } else {
      updateQuestionStatus(reply.question_number);
      createMessage("Interviewer", reply.question);
      answerInput.focus();
    }
  } catch (error) {
    userMessage.remove();
    answerInput.value = answer;
    answerInput.focus();
    showError(error.message);
  } finally {
    waitingForReply = false;
    sendButton.disabled = false;
    thinkingStatus.hidden = true;
  }
}

function appendListItems(list, items, className) {
  const container = document.getElementById(list);
  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }

  items.forEach(function (item) {
    const listItem = document.createElement("li");
    if (className) {
      listItem.className = className;
    }
    listItem.textContent = item;
    container.appendChild(listItem);
  });
}

async function renderReport() {
  const reportButton = document.getElementById("view-report");
  reportButton.disabled = true;
  clearError();
  try {
    const report = await postJson("/api/report", { session_id: sessionId });
    if (
      !report ||
      typeof report !== "object" ||
      !Number.isInteger(report.score) ||
      report.score < 0 ||
      report.score > 100 ||
      typeof report.verdict !== "string" ||
      typeof report.title !== "string" ||
      typeof report.summary !== "string" ||
      !Array.isArray(report.strengths) ||
      !Array.isArray(report.improvements) ||
      !Array.isArray(report.topics) ||
      !report.strengths.every(function (item) { return typeof item === "string"; }) ||
      !report.improvements.every(function (item) { return typeof item === "string"; }) ||
      !report.topics.every(function (item) { return typeof item === "string"; })
    ) {
      throw new Error("The report is incomplete. Please try requesting it again.");
    }

    document.getElementById("report-topic").textContent = selectedTopic.toUpperCase();
    document.getElementById("report-difficulty").textContent = selectedDifficulty;
    document.getElementById("report-question-count").textContent = String(completedQuestionCount);
    document.getElementById("score-number").textContent = String(report.score);
    document.getElementById("score-ring").setAttribute("aria-label", "Score: " + report.score + " out of 100");
    document.getElementById("verdict").textContent = report.verdict;
    document.getElementById("score-heading").textContent = report.title;
    document.getElementById("score-summary").textContent = report.summary;
    appendListItems("strengths-list", report.strengths);
    appendListItems("improvements-list", report.improvements);
    appendListItems("topics-list", report.topics, "topic-tag");
    showScreen("report");
  } catch (error) {
    showError(error.message);
  } finally {
    reportButton.disabled = false;
  }
}

function startNewPractice() {
  sessionId = "";
  currentQuestionNumber = 0;
  maximumQuestions = 0;
  completedQuestionCount = 0;
  waitingForReply = false;
  answerInput.value = "";
  sendButton.disabled = false;
  thinkingStatus.hidden = true;
  showScreen("setup");
  topicInput.focus();
}

topicInput.addEventListener("input", function () {
  topicCount.textContent = topicInput.value.length + " / 80";
});
setupForm.addEventListener("submit", startInterview);
answerForm.addEventListener("submit", submitAnswer);
document.getElementById("view-report").addEventListener("click", function () {
  renderReport();
});
document.getElementById("new-practice").addEventListener("click", startNewPractice);
document.getElementById("home-link").addEventListener("click", function (event) {
  event.preventDefault();
  startNewPractice();
});
