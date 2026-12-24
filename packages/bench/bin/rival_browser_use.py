"""Print what browser-use's `bu.state()` shows of an open tab, as JSON: {"3000": text, ...}.

Runs browser-use's own browser_use/ax.py unchanged. Only its connection to Chrome is replaced: a plain
websocket to the tab instead of the browser-harness daemon.

  uv run --no-project --with websockets rival_browser_use.py <ax.py> <tab's ws url> <max> [<max> ...]
"""

import importlib.util
import itertools
import json
import os
import sys
import threading
import types

from websockets.sync.client import connect

ax_path, ws_url, *sizes = sys.argv[1:]
ws = connect(ws_url, max_size=None)
ids = itertools.count(1)
# ax.py calls cdp() from several threads: one reader hands out the answers.
answers: dict[int, dict] = {}
arrived = threading.Condition()


def read() -> None:
	for raw in ws:
		m = json.loads(raw)
		if 'id' in m:
			with arrived:
				answers[m['id']] = m
				arrived.notify_all()


threading.Thread(target=read, daemon=True).start()


def cdp(method: str, session_id: str | None = None, _response_timeout: float = 60, **params) -> dict:
	n = next(ids)
	ws.send(json.dumps({'id': n, 'method': method, 'params': params}))
	with arrived:
		if not arrived.wait_for(lambda: n in answers, timeout=_response_timeout):
			raise RuntimeError(f'{method}: no answer')
		m = answers.pop(n)
	if 'error' in m:
		raise RuntimeError(str(m['error']))
	return m['result']


harness = types.ModuleType('browser_harness')
harness.helpers = types.SimpleNamespace(_send=lambda m: {'events': []} if m.get('meta') == 'drain_events' else {'session_id': None})
sys.modules['browser_harness'] = harness

spec = importlib.util.spec_from_file_location('ax', ax_path)
ax = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ax)

cdp('DOM.enable')
bu = ax.AxHelpers(cdp, log=lambda _: None)
json.dump({s: str(bu.state(max=int(s))) for s in sizes}, sys.stdout)
sys.stdout.flush()
os._exit(0)  # ax.py's watcher threads never end
