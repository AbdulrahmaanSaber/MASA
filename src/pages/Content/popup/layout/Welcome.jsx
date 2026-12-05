import React from "react";
const Welcome = (props) => (
  <div className="announcement" style={{ marginTop: 50, paddingBottom: 0 }}>
    <div className="announcement-wrap">
      <div className="announcement-details">
        <div className="welcome-title">
          {chrome.i18n.getMessage(
            props.isBack ? "welcomeBackPopupTitle" : "welcomePopupTitle"
          )}
        </div>
        <div className="welcome-description">
          {chrome.i18n.getMessage("welcomePopupDescriptionTop")}
          <br />
          {chrome.i18n.getMessage("welcomePopupDescriptionBottom")}
        </div>
        <button
          className="welcome-cta"
          style={{ border: 0, font: "inherit" }}
          onClick={() => {
            props.clearBack?.();
            props.setOnboarding?.(false);
            props.setContentState?.((prev) => ({
              ...prev,
              onboarding: false,
              showProSplash: false,
            }));
            chrome.storage.local.set({
              onboarding: false,
              showProSplash: false,
              updatingFromOld: false,
            });
          }}
        >
          {chrome.i18n.getMessage("welcomePopupCTA")}
        </button>
      </div>
    </div>
    <div className="welcome-content">
      <div className="welcome-content-wrap">
        <div className="welcome-content-title">
          {chrome.i18n.getMessage("masaFeaturesTitle")}
        </div>
        <p
          className="welcome-content-description"
          style={{ color: "#6E7684", textAlign: "center" }}
        >
          {chrome.i18n.getMessage("masaFeaturesDescription")}
        </p>
        <a
          href={chrome.runtime.getURL("about.html")}
          target="_blank"
          rel="noopener noreferrer"
        >
          {chrome.i18n.getMessage("masaHelpLabel")}
        </a>
      </div>
    </div>
  </div>
);
export default Welcome;
