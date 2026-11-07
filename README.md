# BPMN Editor

Browser BPMN 2.0 editor (Next.js + bpmn-js). Import `.xml` / `.bpmn` (button or drag-drop), edit with the palette and properties panel, flag nodes that need a business/technical decision (amber node + note), export XML / PNG / SVG.

- No backend. Diagram autosaves to browser localStorage.
- Export names follow `YYMMDD_<process>_v<n>_LM<YYMMDD>.<ext>`; importing a file with that pattern bumps the version on the next export of an edited diagram.
- Pairs with the `arti-bpmn-modeler` agent skill (its XML opens here).

    npm install && npm run dev
