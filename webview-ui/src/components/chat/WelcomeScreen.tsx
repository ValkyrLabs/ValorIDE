import React from "react";
import { VSCodeLink } from "@vscode/webview-ui-toolkit/react";
import TelemetryBanner from "@thorapi/components/common/TelemetryBanner";
import Announcement from "@thorapi/components/chat/Announcement";
import HistoryPreview, {
  canPreviewHistoryItem,
} from "@thorapi/components/history/HistoryPreview";
import AutoApproveMenu from "@thorapi/components/chat/AutoApproveMenu";
import type { HistoryItem } from "@shared/HistoryItem";
// Keep the logo available under the same image CSP in packaged and HMR webviews.
import valkyrLabsLogo from "../../../../assets/VALKYR_LABS_INC_LOGO.png?inline";

interface WelcomeScreenProps {
  version: string;
  telemetrySetting: string;
  showAnnouncement: boolean;
  hideAnnouncement: () => void;
  taskHistory: HistoryItem[];
  showHistoryView: () => void;
}

const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  version,
  telemetrySetting,
  showAnnouncement,
  hideAnnouncement,
  taskHistory,
  showHistoryView,
}) => {
  const hasHistory = taskHistory.some(canPreviewHistoryItem);

  return (
    <>
      <div className="valoride-chat-welcome-content">
        {telemetrySetting === "unset" && <TelemetryBanner />}
        {showAnnouncement && (
          <Announcement version={version} hideAnnouncement={hideAnnouncement} />
        )}
        {hasHistory && <HistoryPreview showHistoryView={showHistoryView} />}
        <section
          className={`valoride-chat-welcome${hasHistory ? "" : " valoride-chat-welcome--empty"}`}
          aria-labelledby="chat-welcome-title"
        >
          <a
            className="valoride-wordmark"
            href="https://valkyrlabs.com/valoride"
          >
            <img
              src={valkyrLabsLogo}
              alt="Valkyr Labs"
              width={600}
              height={166}
            />
          </a>
          <h2 id="chat-welcome-title">What are we building?</h2>
          <p>
            Describe a change, ask about your code, or bring a file into the
            conversation.
          </p>
          <VSCodeLink href="https://valkyrlabs.com/thorapi">
            Explore ThorAPI
          </VSCodeLink>
        </section>
      </div>

      <AutoApproveMenu
        style={{
          marginBottom: -2,
          flex: "0 1 auto",
          minHeight: 0,
        }}
      />
    </>
  );
};

export default WelcomeScreen;
