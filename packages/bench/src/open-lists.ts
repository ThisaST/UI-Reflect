/** The current page as `get_ui_snapshot` serves it, after opening every folded list. */
export async function openLists(session: { snapshot(o: object): Promise<{ ir: string }>; act(id: string, action: "click"): Promise<unknown> }): Promise<string> {
  let { ir } = await session.snapshot({});
  for (let round = 0; /…×\d+ more/.test(ir); round++) {
    if (round >= 10) throw new Error("lists still folded after 10 rounds");
    for (const m of ir.matchAll(/#(\S+~more\d+)\s*$/gm)) await session.act(m[1]!, "click");
    ({ ir } = await session.snapshot({}));
  }
  return ir;
}
