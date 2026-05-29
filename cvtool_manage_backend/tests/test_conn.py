#!/usr/bin/env python
import psycopg
import traceback
import sys

try:
    conn = psycopg.connect(
        host='127.0.0.1',
        port=5432,
        dbname='cvtool',
        user='postgres',
        password='postgres',
        connect_timeout=5
    )
    result = 'SUCCESS: Connected!'
    conn.close()
except Exception as e:
    result = 'FAILED: ' + type(e).__name__ + ': ' + repr(e)

with open('conn_result.txt', 'w', encoding='utf-8') as f:
    f.write(result)