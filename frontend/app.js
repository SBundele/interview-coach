"use strict";

const USE_MOCK = true;

const mockQuestions = [
  {
    question: "In your own words, what is a closure in JavaScript?",
    feedback: "Good start. A closure is a function together with access to the lexical environment where it was created."
  },
  {
    question: "If a function returns another function, what happens to the outer function’s variables after it returns?",
    feedback: "That’s right: the returned function can still access its surrounding lexical environment."
  },
  {
    question: "If you call that outer function twice to create two counters, do the counters share their count or keep separate values? Why?",
    feedback: "Nice reasoning. Each call creates its own environment, so each returned counter can keep an independent value."
  }
];

const fixedReport = {
  score: 84,
  verdict: "PASS",
  title: "A solid understanding",
  summary: "You explained the core concept clearly and used a practical example. A little more precision around scope and independent closures will make your answer even stronger.",
  strengths: [
    "Defined a closure accurately in terms of lexical scope.",
    "Connected the idea to a practical counter example.",
    "Explained how a returned function keeps access to its environment."
  ],
  improvements: [
    "Be more specific: a closure retains access to its lexical environment, not just a snapshot of values.",
    "Clarify that each call to the outer function creates its own environment.",
    "Pause briefly before answering follow-up questions."
  ],
  topics: [
    "Lexical environment",
    "Closures in loops",
    "Private state & closures"
  ]
};

const screens = {
  setup: document.getElementById("setup-screen"),
  interview: document.getElementById("interview-screen"),
  finished: document.getElementById("finished-screen"),
  report: document.getElementById("report-screen")
};
const errorBanner = document.getElementById("error-banner");
const setupForm = document.getElementById("setup-form");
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
let currentQuestionIndex = 0;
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
}

function updateQuestionStatus() {
  const questionNumber = currentQuestionIndex + 1;
  questionCount.textContent = "Question " + questionNumber + " of " + mockQuestions.length;
  progress.setAttribute("aria-valuenow", String(questionNumber));
  progressFill.style.width = (questionNumber / mockQuestions.length) * 100 + "%";
}

function startInterview(event) {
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

  if (!USE_MOCK) {
    showError("The interview service is not configured yet. Please try again later.");
    return;
  }

  selectedTopic = topic;
  selectedDifficulty = chosenDifficulty.value;
  currentQuestionIndex = 0;
  waitingForReply = false;
  sessionTopic.textContent = selectedTopic;
  sessionDifficulty.textContent = selectedDifficulty;
  answerInput.value = "";
  sendButton.disabled = false;
  thinkingStatus.hidden = true;
  while (chatStream.firstChild) {
    chatStream.removeChild(chatStream.firstChild);
  }

  updateQuestionStatus();
  createMessage("Interviewer", mockQuestions[currentQuestionIndex].question);
  showScreen("interview");
  answerInput.focus();
}

function getMockReply(questionIndex) {
  return new Promise(function (resolve, reject) {
    window.setTimeout(function () {
      const turn = mockQuestions[questionIndex];
      if (!turn) {
        reject(new Error("No mock interview reply is available."));
        return;
      }
      resolve(turn);
    }, 650);
  });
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

  createMessage("You", answer);
  answerInput.value = "";
  waitingForReply = true;
  sendButton.disabled = true;
  thinkingStatus.hidden = false;

  try {
    if (!USE_MOCK) {
      throw new Error("Interview service unavailable.");
    }

    const reply = await getMockReply(currentQuestionIndex);
    createMessage("Interviewer", reply.feedback);

    if (currentQuestionIndex + 1 < mockQuestions.length) {
      currentQuestionIndex += 1;
      updateQuestionStatus();
      createMessage("Interviewer", mockQuestions[currentQuestionIndex].question);
      answerInput.focus();
    } else {
      showScreen("finished");
    }
  } catch (error) {
    showError("We couldn’t get the next interview response. Your answer is still here; please try sending it again.");
    answerInput.value = answer;
    answerInput.focus();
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

function renderReport() {
  document.getElementById("report-topic").textContent = selectedTopic.toUpperCase();
  document.getElementById("report-difficulty").textContent = selectedDifficulty;
  document.getElementById("score-number").textContent = String(fixedReport.score);
  document.getElementById("score-ring").setAttribute("aria-label", "Score: " + fixedReport.score + " out of 100");
  document.getElementById("verdict").textContent = fixedReport.verdict;
  document.getElementById("score-heading").textContent = fixedReport.title;
  document.getElementById("score-summary").textContent = fixedReport.summary;
  appendListItems("strengths-list", fixedReport.strengths);
  appendListItems("improvements-list", fixedReport.improvements);
  appendListItems("topics-list", fixedReport.topics, "topic-tag");
}

function startNewPractice() {
  currentQuestionIndex = 0;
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
  showScreen("report");
});
document.getElementById("new-practice").addEventListener("click", startNewPractice);
document.getElementById("home-link").addEventListener("click", function (event) {
  event.preventDefault();
  startNewPractice();
});
