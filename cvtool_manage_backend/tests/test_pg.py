import psycopg
import sys

conn = psycopg.connect(
    host='pg',
    port=5432,
    dbname='cvtool',
    user='postgres',
    password='postgres',
    connect_timeout=5
)
print('Connected!')
conn.close()