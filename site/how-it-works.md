---
description: How a web page becomes short text, and how an action is kept honest.
---

# How it works

## From page to text

Chrome builds an accessibility tree for every page: the roles, names and states that a screen reader
uses. UI-Reflect reads that tree over the DevTools protocol and makes it shorter:

1. **Drop what says nothing.** Layout wrappers without a name go, and their contents move up.
2. **Say each thing once.** A link's name is not repeated as text under it, and a label is not repeated
   beside its field.
3. **Fold long runs.** After three of more than ten similar items comes `…×N more`, with an id to open
   it.
4. **Shorten the notation.** Short role names, indentation instead of brackets, and nothing at its
   default value.
5. **Add ids** to what can be used, and only to that.

Things that can be pressed but have no role, such as a `<div>` with a click handler, are found
separately and get an id as well.

## Ids that hold

Each id belongs to one of Chrome's own nodes. When the page changes around an element, its id stays the
same. An id is never given to a second element, so an old one is refused instead of hitting the wrong
thing.

## Actions that do not lie

Before a click, the element is scrolled into view, must hold still, and must be what the browser itself
finds at that point. Afterwards the server checks which element got the press. If anything is off, the
answer is an error.

Then it waits for a page load, for requests that the action started, and for the page to settle: up to 3
seconds, or 10 for a load. What it returns is the difference between before and after.

## Read more

The contracts behind the code are in the repository:
[server](https://github.com/ThisaST/UI-Reflect/blob/main/docs/mcp-server.md),
[page reader](https://github.com/ThisaST/UI-Reflect/blob/main/docs/web-reflector.md) and
[format](https://github.com/ThisaST/UI-Reflect/blob/main/docs/schema-spec.md).
