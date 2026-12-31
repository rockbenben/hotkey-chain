function formatHelpText(example) {
  const literal = /(https?:\/\/[a-zA-Z0-9./?=*_{}-]+|\{"type":"ping"\}|article \{ line-height: 1\.8 \}|article h2|\{[a-z]+\}|#search|#next|hotkey-chain|\d+(?:[.,]\d+)?[×%])/g;
  return example.split(literal).map((part, index) =>
    index % 2 ? `<bdi dir="ltr">${escapeHtmlAttr(part)}</bdi>` : escapeHtmlAttr(part)
  ).join("");
}

function actionParameterHelp(type) {
  const template = document.createElement("template");
  template.innerHTML = generateActionSpecificControls(editingChainId, 0, createAction(type));
  const items = [];
  for (const label of template.content.querySelectorAll("label")) {
    const name = label.textContent.trim().replace(/[:：]$/, "");
    if (!name) continue;
    const field = actionLabelField(label);
    let value = field?.placeholder || "";
    if (field?.tagName === "SELECT") {
      const dynamic = field.matches(".condition-else-select, .run-chain-select");
      value = dynamic ? field.options[0]?.label || "" : Array.from(field.options, option => option.label).join(" · ");
    } else if (field?.type === "number" && field.min && field.max) {
      const unit = field.parentNode.querySelector(".input-group-text")?.textContent || "";
      value = `${field.min} – ${field.max} ${unit}`.trim();
    }
    items.push(`<div><dt>${escapeHtmlAttr(name)}</dt><dd dir="auto">${formatHelpText(value)}</dd></div>`);
  }
  const notes = new Set(Array.from(template.content.querySelectorAll(".form-text"), el => el.textContent.trim()));
  notes.delete(actionInfo(type).purpose);
  const presets = [...template.content.querySelectorAll(".action-preset-chip")];
  const presetTokens = presets.map(chip => {
    const value = chip.dataset.presetValue || "";
    const showCode = value && !value.includes("\n") && value.length <= 45 && !chip.textContent.includes(value);
    return `<span>${escapeHtmlAttr(chip.textContent.trim())}${showCode ? ` <code dir="ltr">${escapeHtmlAttr(value)}</code>` : ""}</span>`;
  }).join("");
  const variables = [...template.content.querySelectorAll(".var-chip")];
  const tokens = variables.map(chip =>
    `<span>${escapeHtmlAttr(chip.textContent.trim())} <code dir="ltr">${escapeHtmlAttr(chip.dataset.var)}</code></span>`
  ).join("");
  return `<dl>${items.join("")}
    <div><dt>${escapeHtmlAttr(t("label_delayBefore"))}</dt><dd>${escapeHtmlAttr(t("help_delay"))}</dd></div>
  </dl>${presetTokens ? `<div class="help-tokens">${presetTokens}</div>` : ""}${tokens ? `<div class="help-tokens">${tokens}</div>` : ""}${[...notes].map(note => `<p class="help-note">${formatHelpText(note)}</p>`).join("")}`;
}

(() => {
  const dialog = document.getElementById("actionHelp");
  const search = document.getElementById("helpSearch");
  const category = document.getElementById("helpCategory");
  const results = document.getElementById("helpResults");
  const detail = document.getElementById("helpDetail");

  function select(button) {
    const previous = results.querySelector("[aria-current]");
    if (previous === button) return;
    if (previous) {
      previous.removeAttribute("aria-current");
      previous.tabIndex = -1;
    }
    button.tabIndex = 0;
    button.setAttribute("aria-current", "true");
    const type = button.dataset.type;
    const { name, purpose, example, category } = actionInfo(type);
    const template = CHAIN_TEMPLATES.find(item => item.helpAction === type);
    const steps = type === ACTION_TYPES.EXTRACT_FILE_LINKS
      ? [{ type, delay: 0 }, { type: ACTION_TYPES.COPY_TEXT, delay: 0, text: "{output}" }]
      : template?.build();
    const flow = steps ? steps.map(step =>
      `<span>${actionTile(step.type, "tiny")}${escapeHtmlAttr(ACTION_NAMES[step.type]())}</span>`
    ).join('<i class="bi bi-arrow-right" aria-hidden="true"></i>') : "";
    const create = editingChainId ? "" : `<button type="button" id="helpCreate" class="btn btn-primary btn-sm"
      data-template="${template?.key || (steps ? "copyFileLinks" : "")}"><i class="bi bi-plus-lg" aria-hidden="true"></i>
      ${escapeHtmlAttr(t("help_create"))}</button>`;
    const ai = requiresAi(type) ? `<span class="ai-chip">${escapeHtmlAttr(t("badge_requiresAi"))}</span>` : "";
    detail.innerHTML = `
      <div class="help-name">
        ${actionTile(type)}
        <div><small>${escapeHtmlAttr(category)}</small>
          <h3 id="helpActionTitle">${escapeHtmlAttr(name)}</h3></div>${ai}
        ${flow ? "" : create}
      </div>
      <p>${formatHelpText(purpose)}</p>
      <section class="help-example">
        <h4><i class="bi bi-lightbulb" aria-hidden="true"></i> ${escapeHtmlAttr(t("help_example"))}</h4>
        ${flow ? `<div class="file-example-flow">${flow}</div>` : ""}
        <p>${formatHelpText(example)}</p>
        ${flow ? create : ""}
      </section>
      <h4>${escapeHtmlAttr(t("help_parameters"))}</h4>
      ${actionParameterHelp(type)}`;
    const buttonCreate = detail.querySelector("#helpCreate");
    if (buttonCreate) buttonCreate.onclick = () => {
      dialog.close();
      if (template) addChainFromTemplate(template.key, true);
      else addNewChain({ name, actions: steps || [createAction(type)] });
    };
    detail.scrollTop = 0;
  }

  function filter(preferred) {
    const { matches, total } = findActions(search.value, category.value);
    document.getElementById("helpCount").textContent = `${matches.length} / ${total}`;
    document.getElementById("helpEmpty").hidden = matches.length > 0;
    results.hidden = detail.hidden = !matches.length;
    results.innerHTML = matches.map(({ type, name }) =>
      `<button type="button" tabindex="-1" data-type="${type}">${actionTile(type, "tiny")}<span>${escapeHtmlAttr(name)}</span></button>`
    ).join("");
    if (!matches.length) {
      detail.replaceChildren();
      return;
    }
    const initial = [...results.children].find(button => button.dataset.type === preferred) || results.firstElementChild;
    select(initial);
    initial.scrollIntoView({ block: "center" });
  }

  function open(type = "open_url") {
    loadActionCategories(category);
    search.value = "";
    dialog.showModal();
    filter(type);
  }

  document.addEventListener("localechange", () => {
    if (!dialog.open) return;
    const selected = results.querySelector("[aria-current]")?.dataset.type;
    const previous = category.value;
    loadActionCategories(category);
    category.value = previous;
    filter(selected);
  });

  document.getElementById("actionHelpBtn").onclick = () => open();
  document.getElementById("chainEditConfig").addEventListener("click", event => {
    const trigger = event.target.closest("[data-help-type]");
    if (trigger) open(trigger.dataset.helpType);
  });
  dialog.querySelector(".btn-close").onclick = () => dialog.close();
  search.oninput = category.onchange = () => filter();
  document.getElementById("helpReset").onclick = () => {
    search.value = "";
    category.value = "all";
    filter();
    search.focus();
  };
  results.onclick = event => {
    const button = event.target.closest("button");
    if (button) select(button);
  };
  dialog.addEventListener("keydown", event => {
    if (!isPlainKey(event) || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    if (event.target !== search && !results.contains(event.target)) return;
    event.preventDefault();
    const current = results.querySelector("[aria-current]");
    if (!current) return;
    const next = event.target === search ? current :
      event.key === "ArrowDown" ? current.nextElementSibling : current.previousElementSibling;
    if (next) {
      select(next);
      next.focus();
    } else if (event.key === "ArrowUp") search.focus();
  });
})();
