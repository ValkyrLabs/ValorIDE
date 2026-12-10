import { useExtensionState } from "@thorapi/context/ExtensionStateContext";
import { vscode } from "@thorapi/utils/vscode";
import { memo } from "react";
import { formatLargeNumber } from "@thorapi/utils/format";
import { FaDollarSign, FaHistory } from "react-icons/fa";
import CoolButton from "../CoolButton";
import { Card } from "react-bootstrap";
import type { HistoryItem } from "@shared/HistoryItem";

type HistoryPreviewProps = {
  showHistoryView: () => void;
};

export const canPreviewHistoryItem = ({ id, ts, task }: HistoryItem): boolean =>
  Boolean(id && ts && task);

const HistoryPreview = ({ showHistoryView }: HistoryPreviewProps) => {
  const { taskHistory } = useExtensionState();
  const handleHistorySelect = (id: string) => {
    if (!id) {
      return;
    }
    vscode.postMessage({ type: "showTaskWithId", text: id });
  };

  const formatDate = (timestamp: number) => {
    const now = new Date();
    const date = new Date(timestamp);

    // Normalize to midnight for day comparisons
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    // Format just the time portion
    const timeStr = date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });

    if (date >= today) {
      return `TODAY AT: ${timeStr}`;
    }

    if (date >= yesterday && date < today) {
      return `YESTERDAY AT: ${timeStr}`;
    }

    // Fallback: full formatted date
    return date
      .toLocaleString("en-US", {
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })
      .replace(", ", " ")
      .toUpperCase();
  };

  return (
    <section
      className="valoride-history-preview"
      aria-labelledby="chat-history-title"
    >
      <h2 id="chat-history-title">Chat History</h2>
      <div>
        {taskHistory
          .filter(canPreviewHistoryItem)
          .slice(0, 3)
          .map((item) => (
            <Card
              className="history-preview-item history-preview-card"
              key={item.id}
              role="button"
              tabIndex={0}
              aria-label={`Open task: ${item.task}`}
              onClick={() => handleHistorySelect(item.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  handleHistorySelect(item.id);
                }
              }}
            >
              <Card.Header>
                <span className="timestamp">{formatDate(item.ts)}</span>
                <span className="history-preview-token-row">
                  Tokens: ↑{formatLargeNumber(item.tokensIn || 0)} ↓
                  {formatLargeNumber(item.tokensOut || 0)}
                </span>
                {!!item.cacheWrites && (
                  <span className="history-preview-meta-row">
                    Cache: +{formatLargeNumber(item.cacheWrites || 0)} →{" "}
                    {formatLargeNumber(item.cacheReads || 0)}
                  </span>
                )}
                {!!item.totalCost && (
                  <span className="history-preview-meta-row">
                    <FaDollarSign />
                    API Cost: ${item.totalCost?.toFixed(4)}
                  </span>
                )}
              </Card.Header>

              <Card.Body>
                <div className="task-text">{item.task}</div>
              </Card.Body>
            </Card>
          ))}
        <div
          style={{
            marginTop: "8px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <CoolButton
            onClick={() => showHistoryView()}
            customStyle={{
              width: "100%",
              fontSize: "1em",
              fontWeight: "bold",
              color: "black",
            }}
          >
            <FaHistory /> View all history
          </CoolButton>
        </div>
      </div>
    </section>
  );
};

export default memo(HistoryPreview);
