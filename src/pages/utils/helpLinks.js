// MASA's local help includes upstream attribution and dependency licenses.
export const HELP_CENTER_URL = chrome.runtime.getURL("about.html");
export const HELP_LINKS = {
  technicalRequirements: `${HELP_CENTER_URL}#troubleshooting`,
  permissionsWhy: `${HELP_CENTER_URL}#permissions`,
  permissionsGrant: `${HELP_CENTER_URL}#permissions`,
  memoryLimit: `${HELP_CENTER_URL}#troubleshooting`,
  editingLimit: `${HELP_CENTER_URL}#editing`,
  trimAndCut: `${HELP_CENTER_URL}#editing`,
  hideToolbar: `${HELP_CENTER_URL}#recording`,
  contactSupport: `${HELP_CENTER_URL}#troubleshooting`,
};
