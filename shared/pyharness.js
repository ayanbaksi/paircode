// The Python side of the test harness. The same source runs inside Pyodide in the
// browser and under a local python3 in the test suite, so both judge alike.
export const PY_HARNESS = String.raw`
import json as __pc_json, math as __pc_math, io as __pc_io, contextlib as __pc_ctx, time as __pc_time, traceback as __pc_tb

__pc_state = {"fn": None}
__pc_MAX_LINES = 100

def __pc_encode(v, depth=0):
    if depth > 40:
        return {"$repr": "[nested too deep]"}
    if v is None or isinstance(v, (bool, str)):
        return v
    if isinstance(v, int):
        return v
    if isinstance(v, float):
        if __pc_math.isnan(v):
            return {"$num": "NaN"}
        if __pc_math.isinf(v):
            return {"$num": "Infinity" if v > 0 else "-Infinity"}
        return v
    if isinstance(v, (list, tuple)):
        return [__pc_encode(x, depth + 1) for x in v]
    if isinstance(v, (set, frozenset)):
        return {"$set": [__pc_encode(x, depth + 1) for x in v]}
    if isinstance(v, dict):
        return {str(k): __pc_encode(x, depth + 1) for k, x in v.items()}
    return {"$repr": repr(v)[:300]}

def __pc_error():
    lines = __pc_tb.format_exc().strip().splitlines()
    where = ""
    for line in lines:
        if 'File "solution.py"' in line and "line" in line:
            where = " (line " + line.split("line ")[1].split(",")[0] + ")"
    return lines[-1] + where

def __pc_logs(buf):
    out = buf.getvalue().splitlines()
    if len(out) > __pc_MAX_LINES:
        out = out[:__pc_MAX_LINES] + ["... more output was cut"]
    return [l[:1000] for l in out]

def __pc_load(code, fn_name):
    ns = {"__name__": "__solution__"}
    buf = __pc_io.StringIO()
    try:
        with __pc_ctx.redirect_stdout(buf):
            exec(compile(code, "solution.py", "exec"), ns)
    except BaseException:
        __pc_state["fn"] = None
        return __pc_json.dumps({"error": __pc_error()})
    fn = ns.get(fn_name)
    if not callable(fn):
        __pc_state["fn"] = None
        return __pc_json.dumps({"error": "Define a function called " + fn_name + "."})
    __pc_state["fn"] = fn
    return __pc_json.dumps({"error": None})

def __pc_case(case_json):
    case = __pc_json.loads(case_json)
    buf = __pc_io.StringIO()
    start = __pc_time.perf_counter()
    try:
        with __pc_ctx.redirect_stdout(buf):
            value = __pc_state["fn"](*case.get("args", []))
        out = {"id": case.get("id"), "output": __pc_encode(value), "error": None}
    except BaseException:
        out = {"id": case.get("id"), "output": None, "error": __pc_error()}
    out["ms"] = round((__pc_time.perf_counter() - start) * 1000, 2)
    out["logs"] = __pc_logs(buf)
    return __pc_json.dumps(out)
`;

/** A standalone script for python3: reads {code, fn, cases} as JSON on stdin, prints results. */
export const PY_CLI = `${PY_HARNESS}
import sys as __pc_sys
__pc_input = __pc_json.loads(__pc_sys.stdin.read())
__pc_loaded = __pc_json.loads(__pc_load(__pc_input["code"], __pc_input["fn"]))
if __pc_loaded["error"]:
    print(__pc_json.dumps({"compileError": __pc_loaded["error"], "results": []}))
else:
    print(__pc_json.dumps({"compileError": None, "results": [__pc_json.loads(__pc_case(__pc_json.dumps(c))) for c in __pc_input["cases"]]}))
`;
