"""Run inside the Hermes gateway using its own tool catalog. Never imports a document."""
from pathlib import Path
import subprocess
import sys
import json
from tools.mcp_tool_schema import mcp_prefixed_tool_name
from tools.tool_search_catalog import build_catalog, search_catalog

probe = """
import asyncio,json,sys
from mcp import ClientSession,StdioServerParameters
from mcp.client.stdio import stdio_client
async def probe():
    async with stdio_client(StdioServerParameters(command=sys.executable,args=[sys.argv[1]])) as conn:
        async with ClientSession(*conn) as client:
            await client.initialize()
            tools=(await client.list_tools()).tools
            assert len(tools)==1
            print(tools[0].model_dump_json())
asyncio.run(probe())
"""
exe = "/opt/data/receipt-bridge/.venv/bin/python"
def schema(script):
    t = json.loads(subprocess.check_output([exe,"-c",probe,str(script)]))
    name = mcp_prefixed_tool_name("kiroku", t["name"])
    assert name=="mcp__kiroku__import_study"
    return {"type":"function","function":{"name":name,"description":t["description"],"parameters":t["inputSchema"]}}

queries = ["kiroku app access records", "kiroku get list read", "Kiroku upload medical document file",
           "kiroku patient lab blood test", "carga este análisis de sangre", "kiroku", "mcp__kiroku__import_study"]
for path in sys.argv[1:]:
    catalog=build_catalog([schema(Path(path))])
    matches=[bool(search_catalog(catalog,q)) for q in queries]
    print(Path(path).name, "consultas encontradas", sum(matches), "/", len(queries), matches)
assert all(matches)
