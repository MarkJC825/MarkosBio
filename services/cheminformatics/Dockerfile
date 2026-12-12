FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends libxrender1 libxext6 libsm6 libexpat1 git build-essential libnetcdf-dev ca-certificates \
    && git clone --depth 1 https://github.com/Discngine/fpocket.git /tmp/fpocket \
    && make -C /tmp/fpocket \
    && install -m 0755 /tmp/fpocket/bin/fpocket /usr/local/bin/fpocket \
    && rm -rf /tmp/fpocket /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app

RUN useradd --create-home --uid 10001 appuser
USER 10001:10001

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health', timeout=3)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1"]
