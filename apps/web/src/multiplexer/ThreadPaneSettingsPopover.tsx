import { Settings2Icon } from "lucide-react";
import { Button } from "~/components/ui/button";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "~/components/ui/number-field";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { ThreadMultiplexerActionRequest } from "./threadMultiplexerAction";
import {
  THREAD_PANE_LAYOUT_POLICIES,
  type ThreadPaneLayoutPolicy,
  type ThreadPaneSettings,
} from "./threadPaneDocument";

export interface ThreadPaneSettingsProps {
  readonly policy: ThreadPaneLayoutPolicy;
  readonly settings: ThreadPaneSettings;
  readonly dispatch: (request: ThreadMultiplexerActionRequest, origin: "settings") => Promise<void>;
}

const LABELS: Record<ThreadPaneLayoutPolicy, string> = {
  manual: "Manual / i3",
  dwindle: "Dwindle",
  "master-stack": "Master + stack",
  "scrolling-tape": "Scrolling tape",
  monocle: "Monocle",
  "all-horizontal": "All horizontal",
  "all-vertical": "All vertical",
};

export function ThreadPaneSettingsPopover(props: ThreadPaneSettingsProps) {
  const setGap = (target: "inner" | "outer", value: number | null) => {
    if (value === null || !Number.isFinite(value)) return;
    const bounded = Math.max(0, Math.min(48, Math.round(value)));
    void props.dispatch(
      {
        id: "layout.gaps-set",
        input: {
          innerGapPx: target === "inner" ? bounded : props.settings.innerGapPx,
          outerGapPx: target === "outer" ? bounded : props.settings.outerGapPx,
        },
      },
      "settings",
    );
  };
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="glass"
            size="icon-xs"
            aria-label="Pane layout settings"
            className="absolute top-2 right-2 z-40"
          />
        }
      >
        <Settings2Icon />
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end" className="w-64" viewportClassName="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">Layout policy</label>
          <Select
            value={props.policy}
            items={THREAD_PANE_LAYOUT_POLICIES.map((value) => ({ value, label: LABELS[value] }))}
            onValueChange={(value) => {
              if (value) {
                void props.dispatch(
                  { id: "layout.policy-set", input: { policy: value as ThreadPaneLayoutPolicy } },
                  "settings",
                );
              }
            }}
          >
            <SelectTrigger size="sm" aria-label="Layout policy">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {THREAD_PANE_LAYOUT_POLICIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {LABELS[value]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        {(["inner", "outer"] as const).map((target) => (
          <NumberField
            key={target}
            aria-label={`${target} pane gap`}
            min={0}
            max={48}
            step={1}
            value={target === "inner" ? props.settings.innerGapPx : props.settings.outerGapPx}
            onValueChange={(value) => setGap(target, value)}
            size="sm"
          >
            <span className="text-xs font-medium capitalize text-muted-foreground">
              {target} gap
            </span>
            <NumberFieldGroup>
              <NumberFieldDecrement aria-label={`Decrease ${target} gap`} />
              <NumberFieldInput aria-label={`${target} gap in pixels`} inputMode="numeric" />
              <NumberFieldIncrement aria-label={`Increase ${target} gap`} />
            </NumberFieldGroup>
          </NumberField>
        ))}
      </PopoverPopup>
    </Popover>
  );
}
