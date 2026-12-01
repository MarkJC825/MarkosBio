FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY worker.py ./worker.py
RUN useradd --create-home --uid 10001 appuser
USER appuser
CMD ["python", "-u", "worker.py"]
