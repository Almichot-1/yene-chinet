#!/bin/sh
# One PostgreSQL server, one database and one user per business service (design 7.1, 10.1).
# Local development only: passwords are "<service>_dev".
set -e
for svc in identity customer supply fleet order matching trip payment notification admin; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" <<SQL
CREATE USER ${svc}_user WITH PASSWORD '${svc}_dev';
CREATE DATABASE ${svc}_db OWNER ${svc}_user;
REVOKE ALL ON DATABASE ${svc}_db FROM PUBLIC;
SQL
done
