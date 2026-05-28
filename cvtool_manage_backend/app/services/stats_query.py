from app.core.config import get_settings


def get_db_type() -> str:
    """自动检测数据库类型"""
    try:
        settings = get_settings()
        db_url = settings.database_url.lower()
        if "dm" in db_url or "dameng" in db_url or "dmmbs" in db_url:
            return "dameng"
        return "postgresql"
    except:
        return "postgresql"


class StatsQuery:
    """统计查询统一接口，自动适配数据库类型"""

    # Core fields mapping
    METRIC_TO_FIELD = {
        "environment": "environment",
        "weather": "weather",
        "time_of_day": "light_condition",
    }

    def get_distribution_sql(self, metric: str) -> str:
        """获取分布统计 SQL"""
        field = self._metric_to_field(metric)
        return f"""
            SELECT {field}, COUNT(*)
            FROM asset_attributes
            WHERE deleted_at IS NULL
            GROUP BY {field}
            ORDER BY COUNT(*) DESC
            LIMIT 20
        """

    def _metric_to_field(self, metric: str) -> str:
        return self.METRIC_TO_FIELD.get(metric, "environment")

    def get_filter_condition(self, field: str, value: str, alias: str = "aa") -> str:
        """生成过滤条件 SQL"""
        from app.config.field_registry import CORE_FIELDS

        if field in CORE_FIELDS:
            return f"{alias}.{field} = '{value}'"
        else:
            # Extra field in JSONB
            return f"{alias}.extra_attributes->>'{field}' = '{value}'"

    def get_environment_distribution_sql(self) -> str:
        """获取环境分布 SQL（兼容模式）"""
        db_type = get_db_type()
        if db_type == "dameng":
            return """
                SELECT
                    CASE
                        WHEN environment IS NULL OR environment = '' THEN '未填写'
                        ELSE environment
                    END as env,
                    COUNT(*) as count
                FROM asset_attributes
                WHERE deleted_at IS NULL
                GROUP BY env
                ORDER BY count DESC
            """
        else:
            return """
                SELECT
                    COALESCE(NULLIF(environment, ''), '未填写') as env,
                    COUNT(*) as count
                FROM asset_attributes
                WHERE deleted_at IS NULL
                GROUP BY env
                ORDER BY count DESC
            """