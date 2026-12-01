FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY worker.py openmm_md.py population_coverage.py ./
RUN pip install --no-cache-dir openmm==8.2.0 && useradd --create-home --uid 10001 appuser
USER appuser
CMD ["python", "-u", "worker.py"]
