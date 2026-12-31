function openChromeDownloads() {
  return openChromePage("downloads");
}

async function readRunHistory() {
  const { hotkeyChainRunHistory } = await chrome.storage.local.get("hotkeyChainRunHistory");
  return Array.isArray(hotkeyChainRunHistory) ? hotkeyChainRunHistory : [];
}

function runErrorText(error) {
  if (error === "Invalid CSS selector") return t("content_invalidSelector", error);
  if (error === "Element not found") return t("content_elementNotFound", error);
  return error;
}

function runIssueText(issue) {
  const nested = issue.nestedIssue && runIssueText(issue.nestedIssue);
  return [issue.chainName, issue.index && `#${issue.index}`, issue.name, runErrorText(issue.error), nested].filter(Boolean).join(" · ");
}

function downloadSummary(counts) {
  const values = [String(counts.submitted), String(counts.matched)];
  if (counts.unconfirmed) return t("downloadsUnconfirmed", "Chrome confirmed $1 / $2 requests. Check Downloads for the last request.", values);
  return t("downloadsSubmitted", "Sent to Chrome for download: $1 / $2", values);
}

function runNotice(result, name) {
  if (!result?.success && !result?.hadErrors) {
    const text = result?.reason === "noWebTab" ? t("toast_noWebTarget", "No web page to act on")
      : runErrorText(result?.error) || t("toast_executeFailed", "Execution failed");
    return { text, failed: true };
  }
  const issue = runProblem(result, name);
  if (!issue && !result?.downloads) return null;
  const text = [issue, result.downloads && downloadSummary(result.downloads)].filter(Boolean).join(" · ");
  const canManageDownloads = !!(result.downloads?.submitted || result.downloads?.unconfirmed);
  return { text, failed: !!result.hadErrors, warning: !!issue && !result.hadErrors, canManageDownloads };
}

function runProblem(result, name) {
  if (result?.cancelled) return t("progress_cancelled", "Stopped");
  if (result?.hadErrors) {
    return result.issue ? [name, t("history_status_error", "Failed"), runIssueText(result.issue)].filter(Boolean).join(" · ")
      : t("msg_chainErrors", "Chain $1: $2 action(s) failed", [name, String(result.errorCount)]);
  }
  if (result?.stoppedEarly) return t("history_status_stopped", "Ended early");
  if (result?.issue) return `${t("history_status_continued", "Continued after error")} · ${runIssueText(result.issue)}`;
  return "";
}

(() => {
  const live = document.createElement("div");
  live.className = "live-run";
  live.innerHTML = `<div role="status"><strong dir="auto"></strong>
    <div><bdi dir="ltr"></bdi> · <span></span></div></div>
    <button type="button"></button><progress></progress>`;
  const stop = live.querySelector("button");
  const progress = live.querySelector("progress");
  let displayedRunId;
  stop.onclick = async () => {
    const runId = displayedRunId;
    if (!runId || stop.disabled) return;
    stop.disabled = true;
    stop.textContent = t("hud_stopping", "Stopping…");
    const response = await chrome.runtime.sendMessage({ action: "cancelChainRun", runId }).catch(() => null);
    if (displayedRunId === runId && !response?.success) {
      renderProgress(response?.progress || { phase: "end", runId });
    }
  };
  let expiry;
  function renderProgress(message) {
    if (message.phase !== "step" && message.runId !== displayedRunId) return;
    clearTimeout(expiry);
    if (message.phase === "end") {
      const restoreFocus = document.activeElement === stop || stop.disabled && document.activeElement === document.body;
      displayedRunId = undefined;
      live.remove();
      if (restoreFocus) {
        const target = ["searchInput", "testChainBtn", "chainSearchInput"]
          .map(id => document.getElementById(id)).find(el => el?.checkVisibility() && !el.disabled);
        target?.focus();
      }
      return;
    }
    expiry = setTimeout(() => renderProgress({ phase: "end", runId: message.runId }), 25000);
    if (message.phase !== "step") return;
    if (displayedRunId !== message.runId) stop.disabled = false;
    displayedRunId = message.runId;
    if (!live.isConnected) {
      (document.querySelector(".sidepanel-footer") || document.body).prepend(live);
    }
    if (!stop.disabled) stop.textContent = message.submitting ? t("downloadsStop", "Stop sending") : t("hud_stop", "Stop");
    live.querySelector("strong").textContent = message.chainName || t("label_unknownChain", "Unknown chain");
    live.querySelector("bdi").textContent = `${message.index} / ${message.total}`;
    live.querySelector("span").textContent = message.downloads ? downloadSummary(message.downloads) : message.actionName;
    progress.max = message.total;
    progress.value = message.index;
    progress.setAttribute("aria-label", message.actionName);
  }

  let awaitingSnapshot = true;
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== chrome.runtime.id || sender.tab || message.action !== "runProgress") return;
    if (message.phase !== "alive") awaitingSnapshot = false;
    renderProgress(message);
  });
  (async () => {
    try {
      const snapshot = await chrome.runtime.sendMessage({ action: "getRunProgress" });
      if (awaitingSnapshot && snapshot) renderProgress(snapshot);
    } catch {}
  })();
})();
