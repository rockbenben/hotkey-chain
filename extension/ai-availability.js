function normalizeAiAvailability(raw) {
  switch (raw) {
    case "available":
    case "readily":
      return "ready";
    case "downloadable":
    case "after-download":
      return "downloadable";
    case "downloading":
      return "downloading";
    case "unavailable":
    case "no":
      return "unavailable";
    default:
      return "unknown";
  }
}

async function readAiAvailability() {
  try {
    const model = globalThis.LanguageModel || globalThis.ai?.languageModel;
    if (model?.availability) return await model.availability();
    if (model?.capabilities) return (await model.capabilities()).available;
    return null;
  } catch (error) {
    return "error: " + String(error?.message || error);
  }
}
