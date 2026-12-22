# Refresh the Graphify index

Graphify is a navigation aid, not the source of truth. The version is pinned to
graphifyy 0.9.132; official PyPI wheel SHA256
118465ee4112d4565f29d615279d7f500b53bf1b0a8f3fcea2d8dd9680bf6a18.
The SQL extra is included for migration parsing. See the [upstream project](https://github.com/Graphify-Labs/graphify).

## On Windows with Docker Desktop

Run in the checkout root:

~~~powershell
docker build -t ottervia-graphify-local:0.9.132 scripts/graphify
$repo=(Get-Location).Path
New-Item -ItemType Directory -Force src/graphify | Out-Null
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges --mount "type=bind,source=$repo,target=/repo,readonly" --mount "type=bind,source=$repo\src\graphify,target=/repo/src/graphify" -w /repo ottervia-graphify-local:0.9.132 python scripts/graphify/refresh.py
docker run --rm --network none --mount "type=bind,source=$repo\src\graphify,target=/graph,readonly" ottervia-graphify-local:0.9.132 graphify def OttiService --graph /graph/graph.json
~~~

The tool image download/install needs public package access once; graph
extraction and queries run with no network, no key, no AI subscription, and
query logging disabled. The source mount is read-only and only the output
directory is writable. This is a development utility, not part of the Ottervia
runtime images.

## Python alternative

In an isolated virtual environment with Python 3.13,
install `graphifyy[sql]==0.9.132` from the official package registry. Then
run `python scripts/graphify/refresh.py` and inspect
`src/graphify/GRAPH_REPORT.md`. Use `graphify def OttiService --graph src/graphify/graph.json`
for exact definitions or `graphify callers OttiService.propose --graph src/graphify/graph.json`
to trace calls. Set `GRAPHIFY_BACKEND=none` and
`GRAPHIFY_QUERY_LOG_DISABLE=1` in the shell for ad-hoc queries.

The refresh script stages a deliberate allowlist of tracked source filenames
and their current contents, excludes tests/fixtures/credentials/dependencies,
sanitizes the subprocess environment and uses code-only extraction. Review
the graph diff before committing, especially after any new source containing
sensitive data. Do not load the large JSON wholesale into a model prompt.
The compact report and targeted graph queries are preferable. Source,
contracts, migrations and tests remain authoritative.