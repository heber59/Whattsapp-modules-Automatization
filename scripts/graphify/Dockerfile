FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
RUN pip download --no-deps --dest /tmp/wheels graphifyy==0.9.132 && echo "118465ee4112d4565f29d615279d7f500b53bf1b0a8f3fcea2d8dd9680bf6a18  /tmp/wheels/graphifyy-0.9.132-py3-none-any.whl" | sha256sum -c - && pip install --no-cache-dir /tmp/wheels/graphifyy-0.9.132-py3-none-any.whl
ENV GRAPHIFY_BACKEND=none GRAPHIFY_QUERY_LOG_DISABLE=1 PYTHONDONTWRITEBYTECODE=1
RUN pip install --no-cache-dir "graphifyy[sql]==0.9.132"
