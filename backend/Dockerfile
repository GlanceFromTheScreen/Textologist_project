FROM python:3.11-slim

# Локально — PyPI. GitLab CI передаёт внутреннее зеркало:
# --build-arg PIP_INDEX_URL=https://repository.researchpark.ru/repository/pypi/simple/
ARG PIP_INDEX_URL=https://pypi.org/simple

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    && rm -rf /var/lib/apt/lists/*

COPY algo/ ./algo/
COPY backend/requirements.txt ./backend/
RUN python -m pip install --no-cache-dir --index-url "${PIP_INDEX_URL}" -r backend/requirements.txt

COPY backend/ ./backend/

RUN chmod +x backend/docker-entrypoint.sh

EXPOSE 8000

ENTRYPOINT ["backend/docker-entrypoint.sh"]
