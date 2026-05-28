# 资产属性表设计方案

## Context

当前 `image_attributes` 以 JSONB 格式存储在 `assets.image_attributes` 字段中，存在以下问题：

1. **统计查询效率低** - 按 `环境`、`天气`、`光照` 等字段分组统计时，需要对 JSONB 进行字符串匹配，无法利用索引
2. **过滤查询慢** - `repositories/asset.py` 中的过滤使用 `JSONB.contains()` 字符串匹配，无法建有效索引
3. **属性扩展困难** - 无法对特定属性建索引、无法轻易添加新属性列
4. **键名不统一** - 写入时用中文键名（环境、天气、光照），过滤时用英文键名（scene、weather、light）

**用户要求**（按优先级）：
1. **DM 兼容** - PostgreSQL + 达梦 双数据库支持
2. **查询效率高** - 核心字段走索引，查询速度快
3. **字段可扩展** - 用户上传的属性字段可能会增加，需支持扩展

**设计原则**：
- 保留现有 `assets.image_attributes` JSONB 字段（不改现有结构）
- 新增 `asset_attributes` 属性表
- 使用下划线英文命名
- 不做历史数据迁移，新表只记录未来的数据

## 方案概述

**分层设计 + 双数据库兼容 + 可配置化扩展**

```
┌─────────────────────────────────────────────────────┐
│  core_fields (独立列 + 索引)                        │
│  - environment, weather, light_condition, scene      │
│  - 查询最快，DM 兼容                                 │
├─────────────────────────────────────────────────────┤
│  extra_attributes (JSONB)                            │
│  - payload_type, 季节, 地区, 设备...                 │
│  - 灵活扩展，不需要改表结构                          │
│  - 未来高频字段可升级为独立列                        │
└─────────────────────────────────────────────────────┘
```

## 优先级

| 优先级 | 目标 | 实现方式 |
|--------|------|----------|
| 1 | DM 兼容 | 独立列 + B-tree 索引，DM 原生支持 |
| 2 | 查询效率高 | core 字段走索引，O(1) 定位 |
| 3 | 字段可扩展 | extra_attributes JSONB + 配置化升级 |

## 表结构设计

```sql
CREATE TABLE asset_attributes (
    id                  VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    asset_id            VARCHAR(36) NOT NULL REFERENCES assets(id) ON DELETE CASCADE,

    -- 核心属性字段（已建索引，DM 兼容）
    environment         VARCHAR(100) DEFAULT '',
    weather             VARCHAR(100) DEFAULT '',
    light_condition     VARCHAR(100) DEFAULT '',
    scene               VARCHAR(100) DEFAULT '',

    -- 原始数据（保留完整原始信息）
    raw_attributes      JSONB DEFAULT '{}',

    -- 扩展字段（灵活扩展，DM 支持 JSONB）
    extra_attributes    JSONB DEFAULT '{}',

    -- 时间戳
    created_at          TIMESTAMP DEFAULT NOW(),
    updated_at          TIMESTAMP DEFAULT NOW(),
    deleted_at          TIMESTAMP
);

-- 索引（B-tree 索引，PostgreSQL 和 DM 都支持）
CREATE INDEX idx_asset_attrs_asset_id ON asset_attributes(asset_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_asset_attrs_environment ON asset_attributes(environment) WHERE deleted_at IS NULL;
CREATE INDEX idx_asset_attrs_weather ON asset_attributes(weather) WHERE deleted_at IS NULL;
CREATE INDEX idx_asset_attrs_light_condition ON asset_attributes(light_condition) WHERE deleted_at IS NULL;
CREATE INDEX idx_asset_attrs_scene ON asset_attributes(scene) WHERE deleted_at IS NULL;
```

## 字段分类策略

### 核心字段（core_fields）

已抽取为独立列，建立索引，查询效率最高。

```python
CORE_FIELDS = ["environment", "weather", "light_condition", "scene"]
```

### 扩展字段（extra_attributes）

通过配置化管理，自动存入 `extra_attributes` JSONB。

```python
# 字段注册表（可配置化）
FIELD_REGISTRY = {
    # 格式: "目标字段名": {"storage": "core|extra", "source_keys": [中文键, 英文键]}
    "payload_type": {"storage": "extra", "source_keys": ["payloadType", "载荷类型"]},
    "季节": {"storage": "extra", "source_keys": ["季节", "season"]},
    "地区": {"storage": "extra", "source_keys": ["地区", "region"]},
    "设备": {"storage": "extra", "source_keys": ["设备", "device"]},
}
```

### 字段升级流程

当某个扩展字段查询频率变高时，可升级为独立列：

```
用户频繁查询"设备"字段
    → 修改配置: FIELD_REGISTRY["设备"]["storage"] = "core"
    → 执行 ALTER TABLE: ADD COLUMN device VARCHAR(100)
    → 创建索引: CREATE INDEX idx_asset_attrs_device ON asset_attributes(device)
    → 重新提取历史数据到 device 列
    → 查询自动切换到独立列
```

## 一键切换机制

### 配置（.env）

```bash
# PostgreSQL 模式
DATABASE_URL=postgresql://postgres:root@localhost:5433/cvtool

# DaMeng 模式（只需改 URL）
DATABASE_URL=dm://dmuser:dmpass@localhost:5236/cvtool
```

### 自动检测数据库类型

```python
# app/core/database.py
from app.core.config import get_settings

def get_db_type() -> str:
    """自动检测数据库类型"""
    db_url = get_settings().database_url.lower()
    if "dm" in db_url or "dameng" in db_url or "dmmbs" in db_url:
        return "dameng"
    return "postgresql"
```

### 统一查询接口

```python
# app/services/stats_query.py
class StatsQuery:
    """统计查询统一接口，自动适配数据库类型"""

    def get_distribution_sql(self, metric: str) -> str:
        db_type = get_db_type()
        field = self._metric_to_field(metric)
        # 独立列查询，两种数据库语法相同
        return f"""
            SELECT {field}, COUNT(*)
            FROM asset_attributes
            WHERE deleted_at IS NULL
            GROUP BY {field}
            ORDER BY COUNT(*) DESC
            LIMIT 20
        """

    def get_filter_condition(self, field: str, value: str, asset_attrs_alias: str = "aa"):
        """生成过滤条件"""
        if field in CORE_FIELDS:
            return f"{asset_attrs_alias}.{field} = '{value}'"
        else:
            # 扩展字段走 JSONB
            return f"aa.extra_attributes->>'{field}' = '{value}'"
```

## 字段映射规则

### 核心字段映射

```python
CORE_FIELD_MAPPING = {
    "环境": "environment",
    "environment": "environment",
    "天气": "weather",
    "weather": "weather",
    "光照": "light_condition",
    "time_of_day": "light_condition",
    "light": "light_condition",
    "场景": "scene",
    "scene": "scene",
}
```

### 扩展字段映射

```python
EXTRA_FIELD_MAPPING = {
    "payload_type": "payload_type",
    "payloadType": "payload_type",
    "载荷类型": "payload_type",
    "季节": "season",
    "season": "season",
    "地区": "region",
    "region": "region",
    "设备": "device",
    "device": "device",
    # 未来可继续扩展...
}
```

## 资产列表过滤增强

### API 参数示例

```
GET /api/v1/assets?scene=城市&weather=晴&light=白天&payload_type=无人机
```

### 字段存储位置

| 字段 | 存储位置 | 查询方式 | 索引 |
|------|----------|----------|------|
| scene | asset_attributes.scene | 独立列 | ✅ |
| light | asset_attributes.light_condition | 独立列 | ✅ |
| weather | asset_attributes.weather | 独立列 | ✅ |
| payload_type | asset_attributes.extra_attributes | JSONB | ❌ |

### Repository 实现

```python
# app/repositories/asset.py
def list_assets(
    self,
    keyword: str = None,
    unit_name: str = None,
    batch_name: str = None,
    class_name: str = None,
    scene: str = None,
    light: str = None,
    weather: str = None,
    payload_type: str = None,
    quality: str = None,
    page: int = 1,
    page_size: int = 20
):
    from app.models.asset_attribute import AssetAttribute
    from app.services.stats_query import StatsQuery

    stats_query = StatsQuery()
    conditions = [Asset.deleted_at.is_(None)]
    join_asset_attrs = False

    # 属性过滤
    if scene:
        conditions.append(AssetAttribute.scene == scene)
        join_asset_attrs = True
    if light:
        conditions.append(AssetAttribute.light_condition == light)
        join_asset_attrs = True
    if weather:
        conditions.append(AssetAttribute.weather == weather)
        join_asset_attrs = True
    if payload_type:
        # payload_type 存在 extra_attributes，JSONB 查询
        conditions.append(
            AssetAttribute.extra_attributes.cast(json.String).contains(f'"payload_type":"{payload_type}"')
        )
        join_asset_attrs = True

    query = self.session.query(Asset)
    if join_asset_attrs:
        query = query.join(AssetAttribute, Asset.id == AssetAttribute.asset_id)

    # ... 其他过滤条件
```

### 向后兼容

- 如果 `asset_attributes` 表不存在或没有对应记录，仍能查询
- 旧数据没有 `asset_attributes` 记录时，join 结果为空，不影响其他查询

## 实施步骤

### 1. 创建模型文件
- **新建**: `app/models/asset_attribute.py`

### 2. 创建 Repository
- **新建**: `app/repositories/asset_attribute.py`
- 实现 `upsert_by_asset_id()` 方法（支持 core + extra 分离）

### 3. 创建统一查询接口
- **新建**: `app/services/stats_query.py`

### 4. 创建字段配置
- **新建**: `app/config/field_registry.py`
- 定义 `CORE_FIELDS`、`FIELD_REGISTRY`

### 5. 修改现有代码

#### 5.1 入库时迁移
- **修改**: `app/services/review_service.py` 的 `stock_in_batch()`
- 从 `pending_assets.image_attributes` 提取字段，core 写入独立列，extra 写入 `extra_attributes`

#### 5.2 统计查询优化
- **修改**: `app/api/v1/stats.py` - `/distribution` 端点改用 `asset_attributes` 表
- **修改**: `app/api/v1/dashboard.py` - 环境分布等统计改用 `asset_attributes` 表

#### 5.3 资产列表过滤
- **修改**: `app/repositories/asset.py` - 增加属性过滤参数
- **修改**: `app/api/v1/assets.py` - 增加查询参数

### 6. 数据库迁移
- **新建 Alembic 迁移**: `xxx_add_asset_attributes_table.py`

## 关键文件路径

| 操作 | 文件路径 |
|------|---------|
| 新建 | `app/models/asset_attribute.py` |
| 新建 | `app/repositories/asset_attribute.py` |
| 新建 | `app/services/stats_query.py` |
| 新建 | `app/config/field_registry.py` |
| 修改 | `app/services/review_service.py` |
| 修改 | `app/repositories/asset.py` |
| 修改 | `app/api/v1/stats.py` |
| 修改 | `app/api/v1/dashboard.py` |
| 修改 | `app/api/v1/assets.py` |
| 新建迁移 | `alembic/versions/xxx_add_asset_attributes.py` |

## 扩展场景说明

### 场景1：用户上传新字段

假设用户上传了新的属性字段"设备类型"：

1. 在 `FIELD_REGISTRY` 中添加映射：
   ```python
   "设备类型": {"storage": "extra", "source_keys": ["设备类型", "device_type"]}
   ```
2. 入库时自动提取并存储到 `extra_attributes`
3. 无需改表结构，立即生效

### 场景2：扩展字段升级为核心字段

假设"设备"字段查询频率变高：

1. 修改配置：
   ```python
   "设备": {"storage": "core", "source_keys": ["设备", "device"]}
   ```
2. 执行数据库变更：
   ```sql
   ALTER TABLE asset_attributes ADD COLUMN device VARCHAR(100);
   CREATE INDEX idx_asset_attrs_device ON asset_attributes(device);
   ```
3. 迁移历史数据到新列
4. 查询自动切换到索引查询

## 验证方案

1. 导入新批次，验证 core 字段写入独立列、extra 字段写入 `extra_attributes`
2. 入库后，验证 `asset_attributes` 数据存在
3. 调用 `/api/v1/stats/distribution?metric=environment` 验证统计正确
4. 删除批次，验证 `asset_attributes` 一同删除
5. 用户上传新字段，验证数据正确存储到 `extra_attributes`
6. **切换 DATABASE_URL 到达梦模式，验证所有查询正常**

## 双数据库兼容性

| 特性 | PostgreSQL | DaMeng |
|------|------------|--------|
| VARCHAR | ✅ | ✅ |
| B-tree 索引 | ✅ | ✅ |
| JSONB | ✅ | ✅ (DM8+) |
| 独立列 + 索引 | ✅ | ✅ |
| 一键切换 | ✅ | ✅ |

**核心保证**：所有核心查询（统计、过滤）都使用独立列 + 索引，两种数据库语法完全兼容。