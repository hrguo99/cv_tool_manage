from app.core.database_strategy import get_database_strategy, get_db_dialect


def get_db_type() -> str:
    """自动检测数据库类型 (兼容旧接口，内部委托给策略模式)"""
    dialect = get_db_dialect()
    return "dameng" if dialect == "dm" else "postgresql"


class StatsQuery:
    """统计查询统一接口，自动适配数据库类型"""

    # Core fields mapping
    METRIC_TO_FIELD = {
        "environment": "environment",
        "weather": "weather",
        "time_of_day": "light_condition",
    }

    def __init__(self):
        self.strategy = get_database_strategy()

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
            # Extra field in JSON - use database-specific JSON extraction
            if self.strategy.is_dameng():
                # DaMeng uses JSON_VALUE function
                return f"JSON_VALUE({alias}.extra_attributes, '$.{field}') = '{value}'"
            else:
                # PostgreSQL uses ->> operator
                return f"{alias}.extra_attributes->>'{field}' = '{value}'"

    def get_environment_distribution_sql(self) -> str:
        """获取环境分布 SQL（兼容模式）"""
        return self.strategy.get_environment_distribution_sql()