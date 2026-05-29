const EMPTY_ATTRIBUTE_VALUES = new Set([null, undefined, "", "-", "未填写", "未提供", "null", "undefined"]);

export const IMAGE_ATTRIBUTE_GROUPS = [
  { key: "影像信息", label: "影像信息", fields: ["影像ID", "文件名", "文件类型", "存储路径", "图像长度", "图像宽度", "中心点经度", "中心点纬度", "中心点高程", "中心点网格编码", "左下角经度", "左下角纬度", "右上角经度", "右上角纬度", "定位精度", "图像分辨率"] },
  { key: "侦察平台信息", label: "侦察平台信息", fields: ["传感器型号", "载荷类型", "无人机经度", "无人机纬度", "无人机海拔高", "无人机角度"] },
  { key: "环境信息", label: "环境信息", fields: ["天气", "环境", "光照", "场景描述"] },
  { key: "来源信息", label: "来源信息", fields: ["采集单位", "采集时间", "任务描述", "录入单位", "录入人员", "录入时间", "标注状态"] },
  { key: "备注信息", label: "备注", fields: ["备注"] },
];

export const OBJECT_ATTRIBUTE_GROUPS = [
  { key: "目标基础", label: "目标基础", fields: ["标注框ID", "影像ID"] },
  { key: "识别属性", label: "识别属性", fields: ["辨识度", "目标型号", "国家地区"] },
  { key: "状态属性", label: "状态属性", fields: ["新旧状态", "特征描述"] },
  { key: "运动属性", label: "运动属性", fields: ["运动方向", "运动速度"] },
  { key: "几何属性", label: "几何属性", fields: ["水平框xmin", "水平框ymin", "水平框xmax", "水平框ymax", "旋转框中心x", "旋转框中心y", "旋转框长度", "旋转框宽度", "旋转框角度"] },
  { key: "标注者信息", label: "标注者信息", fields: ["标注单位", "标注人员", "标注时间", "检查人员", "检查时间"] },
];

export const ATTRIBUTE_LABELS = {
  weather: "天气",
  light: "光照",
  time_of_day: "光照",
  collect_time: "采集时间",
  capture_time: "采集时间",
};

export function isBlankAttributeValue(value) {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value).length === 0;
  return EMPTY_ATTRIBUTE_VALUES.has(`${value}`.trim());
}

export function formatAttributeValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === "object" ? JSON.stringify(item) : item)).join("，");
  }
  if (value && typeof value === "object") return JSON.stringify(value);
  return `${value ?? ""}`;
}

export function attributeLabel(key) {
  return ATTRIBUTE_LABELS[key] || key;
}

function groupKeyMap(groups) {
  const map = new Map();
  groups.forEach((group) => {
    group.fields.forEach((field) => map.set(field, group.key));
  });
  return map;
}

const IMAGE_GROUP_BY_FIELD = groupKeyMap(IMAGE_ATTRIBUTE_GROUPS);
const OBJECT_GROUP_BY_FIELD = groupKeyMap(OBJECT_ATTRIBUTE_GROUPS);

export function groupAttributeRows(rows, scope = "image") {
  const groups = scope === "object" ? OBJECT_ATTRIBUTE_GROUPS : IMAGE_ATTRIBUTE_GROUPS;
  const groupByField = scope === "object" ? OBJECT_GROUP_BY_FIELD : IMAGE_GROUP_BY_FIELD;
  const buckets = new Map(groups.map((group) => [group.key, { ...group, rows: [] }]));
  const other = { key: "其他属性", label: "其他属性", rows: [] };

  rows.forEach((row) => {
    const groupKey = groupByField.get(row.key) || groupByField.get(row.label);
    if (groupKey && buckets.has(groupKey)) {
      buckets.get(groupKey).rows.push(row);
    } else {
      other.rows.push(row);
    }
  });

  const ordered = [...buckets.values()].filter((group) => group.rows.length);
  if (other.rows.length) ordered.push(other);
  return ordered;
}
