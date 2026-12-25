# Grafana

Import dashboards against the Prometheus data source configured by `../prometheus.yml`.
Suggested panels per service (design 10.3): request rate, error rate, p95 latency
(`http_request_duration_seconds`), Kafka consumer lag, outbox age, queue depth,
`events_processed_total` by result. Logs go to Loki (JSON with service, module,
requestId, correlationId, hashed user id).
