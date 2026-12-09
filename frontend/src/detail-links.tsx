import { createContext, lazy, Suspense, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import type { User } from "./lib/api";
import { PlantPreview } from "./plant-directory";

type ActivityStage = "pass" | "cota" | "sis-fs" | "memos";
type Target = { type: "plant"; id: string } | { type: "queue"; stage: ActivityStage | "tdp"; id: string; besidePlant?: boolean; editable?: boolean };
const OpenDetail = createContext<((target: Target, trigger: HTMLElement) => void) | null>(null);
const QueuePreview = lazy(() => import("./work-queue").then(({ QueuePreview }) => ({ default: QueuePreview })));

function detailTarget(to: string): Target | null {
  const [path, query] = to.split("?", 2);
  const params = new URLSearchParams(query);
  const plant = params.get("plant");
  const record = params.get("record");
  const stage = params.get("tab");
  if (path === "/power-plants" && plant) return { type: "plant", id: plant };
  if ((path === "/tdp-projects" || path === "/tdp-mother-projects") && record) return { type: "queue", stage: "tdp", id: record };
  if (path === "/activities" && record && (stage === "pass" || stage === "cota" || stage === "sis-fs" || stage === "memos"))
    return { type: "queue", stage, id: record };
  return null;
}

export function DetailLink({ to, onClick, besidePlant, editable, ...props }: Omit<ComponentProps<typeof Link>, "to"> & { to: string; besidePlant?: boolean; editable?: boolean }) {
  const open = useContext(OpenDetail);
  return (
    <Link {...props} to={to} onClick={event => {
      onClick?.(event);
      if (!open || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.altKey || (props.target && props.target !== "_self")) return;
      const target = detailTarget(to);
      if (!target) return;
      event.preventDefault();
      open(target.type === "queue" ? { ...target, besidePlant, editable } : target, event.currentTarget);
    }} />
  );
}

export function DetailPreviews({ user, children }: { user: User; children: ReactNode }) {
  const { key } = useLocation();
  const [stack, setStack] = useState<{ target: Target; trigger: HTMLElement; location: string }[]>([]);
  const visible = stack.filter(item => item.location === key);
  return (
    <OpenDetail.Provider value={(target, trigger) => setStack(current => [
      ...current.filter(item => item.location === key), { target, trigger, location: key },
    ])}>
      {children}
      {visible.map(({ target, trigger }, index) => {
        const close = () => {
          setStack(current => current.filter(item => item.location === key).slice(0, index));
          requestAnimationFrame(() => trigger.focus());
        };
        return (
          <Suspense key={index + target.id} fallback={<p className="detail-preview-loading" role="status">Loading details…</p>}>
            {target.type === "plant" ? <PlantPreview id={target.id} user={user} close={close} />
              : <QueuePreview stage={target.stage} id={target.id} user={user} close={close} besidePlant={target.besidePlant} editable={target.editable} />}
          </Suspense>
        );
      })}
    </OpenDetail.Provider>
  );
}
