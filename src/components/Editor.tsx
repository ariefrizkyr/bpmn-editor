"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import BpmnModeler from "bpmn-js/lib/Modeler";
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from "bpmn-js-properties-panel";
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "bpmn-js/dist/assets/bpmn-font/css/bpmn.css";
import "@bpmn-io/properties-panel/dist/assets/properties-panel.css";
import { AMBER, AMBER_FILL, BLANK_XML, DECISION_PREFIX, NOTE_FILL } from "@/lib/blank";
import { exportName, metaFromFileName, NameMeta, todayYYMMDD } from "@/lib/filenames";

/* eslint-disable @typescript-eslint/no-explicit-any */
const STORE_KEY = "bpmn-editor:v1";
const FLOW_NODE = /^bpmn:(Task|UserTask|ServiceTask|ManualTask|ScriptTask|SendTask|ReceiveTask|BusinessRuleTask|SubProcess|Transaction|AdHocSubProcess|CallActivity|StartEvent|EndEvent|IntermediateCatchEvent|IntermediateThrowEvent|BoundaryEvent|ExclusiveGateway|ParallelGateway|InclusiveGateway|EventBasedGateway|ComplexGateway)$/;

type Status = { kind: "ok" | "warn" | "error"; text: string } | null;

function download(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("SVG render failed"));
      img.src = url;
    });
    const w = img.naturalWidth || 1200;
    const h = img.naturalHeight || 800;
    const max = 8000;
    const k = Math.min(scale, max / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("PNG encode failed"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function Editor() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const modelerRef = useRef<any>(null);
  const metaRef = useRef<NameMeta>({ created: todayYYMMDD(), slug: "untitled", version: 1 });
  const dirtyRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [dirty, setDirty] = useState(false);
  const [meta, setMeta] = useState<NameMeta>(metaRef.current);
  const [panelOpen, setPanelOpen] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [selMarked, setSelMarked] = useState<null | boolean>(null); // null = nothing markable selected

  const processName = useCallback((): string | null => {
    const m = modelerRef.current;
    if (!m) return null;
    const reg = m.get("elementRegistry");
    const part = reg.filter((e: any) => e.type === "bpmn:Participant")[0];
    if (part?.businessObject?.name) return part.businessObject.name;
    const root = m.get("canvas").getRootElement();
    return root?.businessObject?.name || root?.businessObject?.processRef?.name || null;
  }, []);

  const setMeta2 = (next: NameMeta) => {
    metaRef.current = next;
    setMeta(next);
  };
  const setDirty2 = (v: boolean) => {
    dirtyRef.current = v;
    setDirty(v);
  };

  const persist = useCallback(() => {
    const m = modelerRef.current;
    if (!m) return;
    m.saveXML({ format: true })
      .then(({ xml }: { xml: string }) => {
        localStorage.setItem(STORE_KEY, JSON.stringify({ xml, meta: metaRef.current, dirty: dirtyRef.current }));
      })
      .catch(() => {});
  }, []);

  const loadXml = useCallback(
    async (xml: string, fileName: string | null, opts?: { restore?: NameMeta; dirty?: boolean }) => {
      const m = modelerRef.current;
      try {
        const { warnings } = await m.importXML(xml);
        m.get("canvas").zoom("fit-viewport", "auto");
        const next = opts?.restore ?? metaFromFileName(fileName ?? "untitled.xml", processName());
        setMeta2(next);
        setDirty2(opts?.dirty ?? false);
        setStatus(
          warnings?.length
            ? { kind: "warn", text: `Imported ${fileName ?? "diagram"} with ${warnings.length} warning(s): ${warnings.slice(0, 2).map((w: any) => w.message).join(" | ")}` }
            : fileName ? { kind: "ok", text: `Imported ${fileName}` } : null,
        );
        persist();
      } catch (e: any) {
        setStatus({ kind: "error", text: `Could not import: ${e?.message ?? e}` });
      }
    },
    [persist, processName],
  );

  useEffect(() => {
    const modeler: any = new BpmnModeler({
      container: canvasRef.current!,
      propertiesPanel: { parent: panelRef.current! },
      additionalModules: [BpmnPropertiesPanelModule, BpmnPropertiesProviderModule],
      keyboard: { bindTo: document },
    });
    modelerRef.current = modeler;

    const cs = modeler.get("commandStack");
    modeler.on("commandStack.changed", () => {
      setCanUndo(cs.canUndo());
      setCanRedo(cs.canRedo());
      setDirty2(true);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(persist, 500);
    });
    modeler.on("selection.changed", ({ newSelection }: any) => {
      const el = newSelection?.length === 1 ? newSelection[0] : null;
      if (el && FLOW_NODE.test(el.type)) setSelMarked(isMarked(el));
      else setSelMarked(null);
    });

    let restored = false;
    /* eslint-disable react-hooks/set-state-in-effect -- initial restore of persisted session */
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s?.xml) {
          restored = true;
          loadXml(s.xml, null, { restore: s.meta, dirty: !!s.dirty }).then(() => setStatus({ kind: "ok", text: "Restored your last session" }));
        }
      }
    } catch {}
    if (!restored) loadXml(BLANK_XML, null, { restore: { created: todayYYMMDD(), slug: "untitled", version: 1 }, dirty: false });
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */

    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      modeler.destroy();
      modelerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // drag & drop import
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        setDragging(true);
      }
    };
    const leave = (e: DragEvent) => {
      if (e.relatedTarget === null) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      const f = e.dataTransfer?.files?.[0];
      if (!f) return;
      e.preventDefault();
      setDragging(false);
      importFile(f);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function importFile(f: File) {
    if (dirtyRef.current && !window.confirm("You have unexported changes. Replace the current diagram?")) return;
    f.text().then((t) => loadXml(t, f.name));
  }

  function newDiagram() {
    if (dirtyRef.current && !window.confirm("You have unexported changes. Start a new diagram?")) return;
    loadXml(BLANK_XML, null, { restore: { created: todayYYMMDD(), slug: "untitled", version: 1 }, dirty: false });
  }

  function isMarked(el: any): boolean {
    try {
      return String(el.di?.get("bioc:stroke") || "").toLowerCase() === AMBER;
    } catch {
      return false;
    }
  }

  function toggleDecision() {
    const m = modelerRef.current;
    const sel = m.get("selection").get();
    if (sel.length !== 1 || !FLOW_NODE.test(sel[0].type)) return;
    const el = sel[0];
    const modeling = m.get("modeling");
    if (isMarked(el)) {
      modeling.setColor(el, { stroke: null, fill: null });
      const notes = (el.outgoing || [])
        .filter((c: any) => c.type === "bpmn:Association" && String(c.target?.businessObject?.text || "").startsWith(DECISION_PREFIX))
        .map((c: any) => c.target);
      if (notes.length) modeling.removeElements(notes);
      setSelMarked(false);
      return;
    }
    modeling.setColor(el, { stroke: AMBER, fill: AMBER_FILL });
    const parent = el.parent && el.parent.type !== "label" ? el.parent : m.get("canvas").getRootElement();
    const note = modeling.createShape({ type: "bpmn:TextAnnotation" }, { x: Math.round(el.x + el.width / 2 + 40), y: Math.round(el.y - 90) }, parent);
    modeling.updateProperties(note, { text: `${DECISION_PREFIX}: Business / Technical / Feasibility\nQuestion: \nOwner: ` });
    modeling.setColor(note, { stroke: AMBER, fill: NOTE_FILL });
    modeling.connect(el, note, { type: "bpmn:Association" });
    m.get("selection").select(note);
    try {
      m.get("directEditing").activate(note);
    } catch {}
    setSelMarked(true);
  }

  async function doExport(kind: "xml" | "svg" | "png") {
    const m = modelerRef.current;
    const info = exportName(metaRef.current, dirtyRef.current, kind);
    try {
      if (kind === "xml") {
        const { xml } = await m.saveXML({ format: true });
        download(info.name, new Blob([xml], { type: "application/xml" }));
      } else {
        const { svg } = await m.saveSVG();
        download(info.name, kind === "svg" ? new Blob([svg], { type: "image/svg+xml" }) : await svgToPng(svg));
      }
      if (dirtyRef.current) {
        setMeta2({ ...metaRef.current, version: info.version });
        setDirty2(false);
        persist();
      }
      setStatus({ kind: "ok", text: `Exported ${info.name}` });
    } catch (e: any) {
      setStatus({ kind: "error", text: `Export failed: ${e?.message ?? e}` });
    }
  }

  const next = exportName(meta, dirty, "xml").name.replace(/\.xml$/, "");
  const btn = "rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-white";

  return (
    <div className="flex h-screen flex-col bg-neutral-50 text-neutral-900">
      <header className="flex flex-wrap items-center gap-2 border-b border-neutral-300 bg-white px-3 py-2">
        <h1 className="mr-2 text-base font-semibold tracking-tight">BPMN Editor</h1>
        <button className={btn} onClick={newDiagram}>New</button>
        <button className={btn} onClick={() => fileRef.current?.click()}>Import XML</button>
        <input ref={fileRef} type="file" accept=".xml,.bpmn,application/xml,text/xml" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ""; }} />
        <span className="mx-1 h-5 w-px bg-neutral-300" />
        <button className={btn} onClick={() => doExport("xml")} disabled={!ready}>Export XML</button>
        <button className={btn} onClick={() => doExport("png")} disabled={!ready}>PNG</button>
        <button className={btn} onClick={() => doExport("svg")} disabled={!ready}>SVG</button>
        <span className="mx-1 h-5 w-px bg-neutral-300" />
        <button className={btn} onClick={() => modelerRef.current?.get("commandStack").undo()} disabled={!canUndo}>Undo</button>
        <button className={btn} onClick={() => modelerRef.current?.get("commandStack").redo()} disabled={!canRedo}>Redo</button>
        <button className={btn} onClick={() => modelerRef.current?.get("canvas").zoom("fit-viewport", "auto")}>Fit</button>
        <span className="mx-1 h-5 w-px bg-neutral-300" />
        <button
          className={`${btn} ${selMarked ? "!border-amber-600 !bg-amber-100" : ""}`}
          onClick={toggleDecision}
          disabled={selMarked === null}
          title="Select one node, then flag it as needing a business / technical decision"
        >
          {selMarked ? "Clear decision flag" : "\u26A0 Needs decision"}
        </button>
        <button className={`${btn} ml-auto`} onClick={() => setPanelOpen((v) => !v)}>
          {panelOpen ? "Hide properties" : "Show properties"}
        </button>
      </header>

      <div className="flex items-center gap-3 border-b border-neutral-200 bg-white px-3 py-1 text-xs text-neutral-600">
        <span>Next export: <code className="rounded bg-neutral-100 px-1">{next}.[xml|png|svg]</code></span>
        {dirty && <span className="text-amber-700">unexported changes</span>}
        {status && (
          <span className={status.kind === "error" ? "text-red-700" : status.kind === "warn" ? "text-amber-700" : "text-emerald-700"}>
            {status.text}
          </span>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1">
        <div ref={canvasRef} className="bpmn-canvas min-w-0 flex-1 bg-white" />
        <aside ref={panelRef} className={`bpmn-panel w-80 shrink-0 overflow-y-auto border-l border-neutral-300 bg-white ${panelOpen ? "" : "hidden"}`} />
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center border-4 border-dashed border-amber-500 bg-amber-50/80 text-lg font-medium text-amber-900">
            Drop a BPMN .xml / .bpmn file to import
          </div>
        )}
      </div>
    </div>
  );
}
