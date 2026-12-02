const form = document.getElementById("promptForm");
const controls = document.getElementById("promptControls");
const input = document.getElementById("promptValue");
const label = document.getElementById("promptLabel");
const cancel = document.getElementById("promptCancel");
const submit = document.getElementById("promptSubmit");
const port = chrome.runtime.connect({ name: location.hash.slice(1) });

port.onMessage.addListener(({ text, defaultValue, confirmation, locale, title, cancel: cancelText, confirm }) => {
  applyTextDirection(locale);
  document.title = title;
  label.textContent = text;
  label.htmlFor = confirmation ? "" : input.id;
  input.classList.toggle("d-none", confirmation);
  input.value = defaultValue ?? "";
  cancel.textContent = cancelText;
  submit.textContent = confirm;
  controls.disabled = false;
  if (confirmation) {
    cancel.focus();
  } else {
    input.focus();
    input.select();
  }
});

function finish(confirmed) {
  if (controls.disabled) return;
  controls.disabled = true;
  port.postMessage({ confirmed, value: confirmed ? input.value : "" });
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  finish(true);
});
cancel.addEventListener("click", () => finish(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !event.isComposing) {
    event.preventDefault();
    finish(false);
  }
});
port.onDisconnect.addListener(() => {
  void chrome.runtime.lastError;
  window.close();
});
