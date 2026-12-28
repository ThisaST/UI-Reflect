---
description: Use UI-Reflect from your own TypeScript or JavaScript code, without MCP.
---

# Library

Three packages, all MIT licensed, for Node 24 or later:

| Package | What it is for |
|---|---|
| [`@ui-reflect/mcp-server`](https://www.npmjs.com/package/@ui-reflect/mcp-server) | The server, and `ReflectSession`, the object behind its tools |
| [`@ui-reflect/reflect-web`](https://www.npmjs.com/package/@ui-reflect/reflect-web) | Turns Chrome's accessibility tree into the compact form |
| [`@ui-reflect/schema`](https://www.npmjs.com/package/@ui-reflect/schema) | Types, text and JSON formats, diffs, token counting |

## Drive a page from a script

```bash
npm install @ui-reflect/mcp-server @ui-reflect/reflect-web
```

<<< ../examples/drive.mjs{js}

`snapshot()`, `perform()`, `steps()`, `check()`, `describe()` and `diff()` return what the
[tools](./tools) return.

## Convert a tree you already have

`reflectAXTree` takes the result of the DevTools call `Accessibility.getFullAXTree`. It imports nothing
from Node, so it is meant to run in a Chrome extension as well.

```ts
import { reflectAXTree } from "@ui-reflect/reflect-web";
import { measureTokens, serializeText } from "@ui-reflect/schema";

const { tree } = reflectAXTree(axTree);
const text = serializeText(tree, { text: "bare", refs: true });
console.log(text, measureTokens(text, "o200k_base"));
```

`text: "bare"` with `refs: true` is what the MCP server sends. `text: "outline"` holds long texts back
behind ids.

## Formats

- **Text** (`serializeText`) is for agents, and one-way.
- **JSON** (`serialize`, `parse`) can be read back, and is what diffs are made of.
- **Diffs** (`computeDiff`, `applyDiff`) match elements by id. Applying a diff gives exactly the next
  tree.

The full contract is in the
[schema specification](https://github.com/ThisaST/UI-Reflect/blob/main/docs/schema-spec.md).
