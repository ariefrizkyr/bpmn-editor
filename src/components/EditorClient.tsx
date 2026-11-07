"use client";

import dynamic from "next/dynamic";

const Editor = dynamic(() => import("@/components/Editor"), {
  ssr: false,
  loading: () => <div className="p-6 text-sm text-neutral-500">Loading editor...</div>,
});

export default function EditorClient() {
  return <Editor />;
}
