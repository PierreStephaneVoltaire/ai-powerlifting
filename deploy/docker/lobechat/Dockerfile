FROM lobehub/lobe-chat-database@sha256:20136c08da376da970ad659d58c553effa739cb7cde8b936eb1d30716649b893

USER root
COPY patch-s3-credentials.mjs /tmp/patch-s3-credentials.mjs
RUN node /tmp/patch-s3-credentials.mjs /app/.next/server/chunks/74774.js && rm /tmp/patch-s3-credentials.mjs
USER nextjs