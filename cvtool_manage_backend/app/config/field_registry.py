# Core fields - stored as independent columns with indexes
CORE_FIELDS = ["environment", "weather", "light_condition", "scene"]

# Field registry - manages all attribute fields
# Format: "target_field": {"storage": "core|extra", "source_keys": [keys to extract from image_attributes]}
FIELD_REGISTRY = {
    # Core fields (independent columns with indexes)
    "environment": {"storage": "core", "source_keys": ["环境", "environment"]},
    "weather": {"storage": "core", "source_keys": ["天气", "weather"]},
    "light_condition": {"storage": "core", "source_keys": ["光照", "light", "time_of_day"]},
    "scene": {"storage": "core", "source_keys": ["场景", "scene"]},

    # Extra fields (stored in extra_attributes JSONB)
    "payload_type": {"storage": "extra", "source_keys": ["payloadType", "载荷类型"]},
    "季节": {"storage": "extra", "source_keys": ["季节", "season"]},
    "地区": {"storage": "extra", "source_keys": ["地区", "region"]},
    "设备": {"storage": "extra", "source_keys": ["设备", "device"]},
}

# Source key to target field mapping (flat lookup)
SOURCE_KEY_TO_FIELD = {}
for target, config in FIELD_REGISTRY.items():
    for key in config["source_keys"]:
        SOURCE_KEY_TO_FIELD[key] = target


def extract_core_field(source_keys: list, data: dict) -> str:
    """Extract a core field value from source data"""
    for key in source_keys:
        if key in data and data[key]:
            return str(data[key])
    return ""


def extract_extra_fields(data: dict) -> dict:
    """Extract all extra fields from source data"""
    extra = {}
    for target, config in FIELD_REGISTRY.items():
        if config["storage"] == "extra":
            source_keys = config["source_keys"]
            for key in source_keys:
                if key in data and data[key]:
                    extra[target] = str(data[key])
                    break
    return extra