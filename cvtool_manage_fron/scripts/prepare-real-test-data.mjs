import fs from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";

const sourceDir = process.argv[2] || "E:/data_tool/label_tool_client/testimages/test";
const outputDir = process.argv[3] || path.resolve(".tmp", "expanded-real-test-data");
const zipPath = process.argv[4] || path.resolve(".tmp", "expanded-real-test-data.zip");

const classNames = [
  "军用卡车",
  "民用车辆",
  "坦克",
  "民用飞机",
  "军用飞机",
  "军用直升机",
  "步兵战车",
  "装甲输送车",
  "自行火炮",
  "牵引火炮",
  "火箭炮",
  "防空导弹车",
  "雷达车",
  "通信指挥车",
  "工程保障车",
  "油料补给车",
  "弹药运输车",
  "救护车",
  "越野车",
  "重型运输车",
  "集装箱卡车",
  "牵引车",
  "客车",
  "轿车",
  "皮卡",
  "工程机械",
  "履带式工程车",
  "固定翼无人机",
  "旋翼无人机",
  "运输机",
  "战斗机",
  "轰炸机",
  "预警机",
  "加油机",
  "教练机",
  "民航客机",
  "支线飞机",
  "公务机",
  "直升机",
  "舰载直升机",
  "拖车",
  "机场保障车",
  "地面电源车",
  "登机车",
  "消防车",
  "叉车",
  "目标残骸",
  "未知目标",
];

const imageExtensions = new Set([".jpg", ".jpeg", ".png", ".bmp", ".webp"]);
const environments = ["平原", "山地", "城市", "港口", "机场", "荒漠", "林地", "丘陵", "海岸", "雪地", "训练场", "道路"];
const weatherValues = ["晴天", "多云", "雨天", "雾天", "沙尘", "雪天", "低能见度", "阴天"];
const lightValues = ["白天", "夜间", "黄昏", "晨曦", "逆光", "阴天散射光", "强反光"];
const payloadValues = ["可见光", "红外", "SAR", "多光谱", "高清光电", "倾斜摄影", "宽幅侦察"];
const sensorValues = [
  "无人机 / 大疆 / 大疆001",
  "无人机 / 纵横 / CW-30",
  "卫星 / 光学 / GF-2",
  "卫星 / SAR / GF-3",
  "车载 / 光电吊舱 / EO-12",
  "固定监控 / 长焦 / LENS-800",
  "机载 / 多光谱 / MS-06",
];
const visibilityValues = ["优", "良", "中", "低", "受雾影响", "受沙尘影响"];
const loadStatusValues = ["空载", "轻载", "中载", "满载", "外挂设备", "疑似伪装"];
const directionValues = ["静止", "向北", "向南", "向东", "向西", "左转", "右转", "起飞", "降落"];
const speedValues = ["0km/h", "低速", "中速", "高速", "滑行", "悬停"];
const countryValues = ["未知", "中国", "俄罗斯", "美国", "欧洲", "中东", "其他"];
const conditionValues = ["全新", "九成新", "轻微磨损", "老旧", "受损", "伪装覆盖"];
const confidenceValues = ["高可信", "较清晰", "中等清晰", "低清晰", "需复核"];
const occlusionValues = ["无遮挡", "轻微遮挡", "中度遮挡", "严重遮挡", "局部出框"];

function pick(list, index, salt = 0) {
  return list[Math.abs(index + salt) % list.length];
}

function clamp01(value, min = 0.01, max = 0.99) {
  return Math.max(min, Math.min(max, value));
}

function normalizeLabelLine(line, imageIndex, objectIndex) {
  const parts = line.trim().split(/\s+/);
  if (parts.length < 5) return null;
  const classId = (imageIndex + objectIndex * 7) % classNames.length;
  return [classId, ...parts.slice(1, 5)].join(" ");
}

function shiftedLabelLine(line, imageIndex, salt) {
  const parts = line.trim().split(/\s+/).map(Number);
  if (parts.length < 5 || parts.some((value) => Number.isNaN(value))) return null;
  const classId = (imageIndex * 3 + salt) % classNames.length;
  const x = clamp01(parts[1] + (((imageIndex + salt) % 5) - 2) * 0.015);
  const y = clamp01(parts[2] + (((imageIndex + salt) % 7) - 3) * 0.012);
  const width = clamp01(parts[3] * 0.78, 0.025, 0.85);
  const height = clamp01(parts[4] * 0.78, 0.025, 0.85);
  return [classId, x.toFixed(6), y.toFixed(6), width.toFixed(6), height.toFixed(6)].join(" ");
}

function anchorFromYolo(line, width, height) {
  const [, rawX, rawY, rawW, rawH] = line.trim().split(/\s+/).map(Number);
  const x1 = Math.max(0, (rawX - rawW / 2) * width);
  const y1 = Math.max(0, (rawY - rawH / 2) * height);
  const x2 = Math.min(width, (rawX + rawW / 2) * width);
  const y2 = Math.min(height, (rawY + rawH / 2) * height);
  return {
    x1: Number(x1.toFixed(2)),
    y1: Number(y1.toFixed(2)),
    x2: Number(x2.toFixed(2)),
    y2: Number(y2.toFixed(2)),
  };
}

function annotationFromLine(line, originalAnnotation, imageIndex, objectIndex, imageId, width, height) {
  const classId = Number(line.trim().split(/\s+/)[0]);
  const className = classNames[classId] || `class_${classId}`;
  const anchor = anchorFromYolo(line, width, height);
  const targetId = `${imageId}-${String(objectIndex + 1).padStart(4, "0")}`;
  return {
    ...(originalAnnotation || {}),
    shape_id: originalAnnotation?.shape_id || `shape-${imageIndex}-${objectIndex + 1}`,
    target_id: originalAnnotation?.target_id || targetId,
    bbox_index: objectIndex,
    class_id: className,
    class_name: className,
    description: originalAnnotation?.description || `${className} 目标，扩展压力测试样本`,
    attributes: {
      ...(originalAnnotation?.attributes || {}),
      "标注框ID": targetId,
      "影像ID": imageId,
      "水平框xmin": `${anchor.x1.toFixed(2)}`,
      "水平框ymin": `${anchor.y1.toFixed(2)}`,
      "水平框xmax": `${anchor.x2.toFixed(2)}`,
      "水平框ymax": `${anchor.y2.toFixed(2)}`,
      "旋转框中心x": `${((anchor.x1 + anchor.x2) / 2).toFixed(2)}`,
      "旋转框中心y": `${((anchor.y1 + anchor.y2) / 2).toFixed(2)}`,
      "旋转框长度": `${Math.abs(anchor.x2 - anchor.x1).toFixed(2)}`,
      "旋转框宽度": `${Math.abs(anchor.y2 - anchor.y1).toFixed(2)}`,
      "辨识度": pick(confidenceValues, imageIndex, objectIndex),
      "新旧状态": pick(conditionValues, imageIndex, objectIndex),
      "目标型号": `${className}-型号-${String((imageIndex + objectIndex) % 18 + 1).padStart(2, "0")}`,
      "国家地区": pick(countryValues, imageIndex, objectIndex),
      "运动方向": pick(directionValues, imageIndex, objectIndex),
      "运动速度": pick(speedValues, imageIndex, objectIndex),
      "遮挡程度": pick(occlusionValues, imageIndex, objectIndex),
      "载荷状态": pick(loadStatusValues, imageIndex, objectIndex),
      "检查人员": `质检员${(imageIndex % 5) + 1}`,
    },
    anchor,
  };
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function addDirectoryToZip(zip, dir, prefix = "") {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const zipName = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await addDirectoryToZip(zip, fullPath, zipName);
    } else {
      zip.file(zipName.replace(/\\/g, "/"), await fs.readFile(fullPath));
    }
  }
}

async function main() {
  const sourceImages = path.join(sourceDir, "images");
  const sourceLabels = path.join(sourceDir, "labels");
  const sourceDescriptions = path.join(sourceDir, "descriptions");
  const outputImages = path.join(outputDir, "images");
  const outputLabels = path.join(outputDir, "labels");
  const outputDescriptions = path.join(outputDir, "descriptions");

  await fs.access(sourceImages);
  await fs.access(sourceLabels);
  await fs.access(sourceDescriptions);

  await fs.rm(outputDir, { recursive: true, force: true });
  await ensureDir(outputImages);
  await ensureDir(outputLabels);
  await ensureDir(outputDescriptions);
  await ensureDir(path.dirname(zipPath));

  const imageFiles = (await fs.readdir(sourceImages))
    .filter((fileName) => imageExtensions.has(path.extname(fileName).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, "zh-CN"));

  const classCoverage = new Map(classNames.map((name) => [name, { images: new Set(), objects: 0 }]));
  const attrCoverage = {
    "环境": new Set(),
    "天气": new Set(),
    "光照": new Set(),
    "载荷类型": new Set(),
    "传感器型号": new Set(),
    "能见度": new Set(),
    "载荷状态": new Set(),
  };
  let totalObjects = 0;

  await fs.writeFile(path.join(outputLabels, "classes.txt"), `${classNames.join("\n")}\n`, "utf8");

  for (let imageIndex = 0; imageIndex < imageFiles.length; imageIndex += 1) {
    const imageFile = imageFiles[imageIndex];
    const stem = path.basename(imageFile, path.extname(imageFile));
    await fs.copyFile(path.join(sourceImages, imageFile), path.join(outputImages, imageFile));

    const labelPath = path.join(sourceLabels, `${stem}.txt`);
    const sourceLabelText = await fs.readFile(labelPath, "utf8").catch(() => "");
    const sourceLines = sourceLabelText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const labelLines = sourceLines.map((line, objectIndex) => normalizeLabelLine(line, imageIndex, objectIndex)).filter(Boolean);
    if (labelLines.length && imageIndex % 5 === 0) {
      const shifted = shiftedLabelLine(labelLines[0], imageIndex, 11);
      if (shifted) labelLines.push(shifted);
    }
    if (labelLines.length && imageIndex % 11 === 0) {
      const shifted = shiftedLabelLine(labelLines[labelLines.length - 1], imageIndex, 23);
      if (shifted) labelLines.push(shifted);
    }
    await fs.writeFile(path.join(outputLabels, `${stem}.txt`), `${labelLines.join("\n")}\n`, "utf8");

    const descPath = path.join(sourceDescriptions, `${stem}_desc.json`);
    const desc = JSON.parse(await fs.readFile(descPath, "utf8").catch(() => "{}"));
    const imageAttrs = desc.image_attributes && typeof desc.image_attributes === "object" ? desc.image_attributes : {};
    const width = Number(imageAttrs["图像宽度"] || 0) || 1000;
    const height = Number(imageAttrs["图像长度"] || 0) || 1000;
    const imageId = imageAttrs["影像ID"] || `${stem}-${imageIndex + 1}`;
    const env = pick(environments, imageIndex);
    const weather = pick(weatherValues, imageIndex, 2);
    const light = pick(lightValues, imageIndex, 4);
    const payload = pick(payloadValues, imageIndex, 6);
    const sensor = pick(sensorValues, imageIndex, 8);
    const visibility = pick(visibilityValues, imageIndex, 10);

    attrCoverage["环境"].add(env);
    attrCoverage["天气"].add(weather);
    attrCoverage["光照"].add(light);
    attrCoverage["载荷类型"].add(payload);
    attrCoverage["传感器型号"].add(sensor);
    attrCoverage["能见度"].add(visibility);

    const annotations = labelLines.map((line, objectIndex) => {
      const row = annotationFromLine(line, desc.annotations?.[objectIndex], imageIndex, objectIndex, imageId, width, height);
      classCoverage.get(row.class_name)?.images.add(imageFile);
      classCoverage.get(row.class_name).objects += 1;
      attrCoverage["载荷状态"].add(row.attributes["载荷状态"]);
      totalObjects += 1;
      return row;
    });

    const nextDesc = {
      ...desc,
      version: 2,
      image: imageFile,
      image_attributes: {
        ...imageAttrs,
        "文件名": imageFile,
        "环境": env,
        "天气": weather,
        "光照": light,
        "载荷类型": payload,
        "传感器型号": sensor,
        "能见度": visibility,
        "任务类型": pick(["目标识别", "道路巡检", "机场监视", "港口侦察", "装甲目标普查", "低空巡查"], imageIndex, 12),
        "拍摄高度": `${80 + (imageIndex % 12) * 35}m`,
        "视角": pick(["俯视", "斜视", "侧视", "正视"], imageIndex, 14),
        "采集单位": pick(["单位1", "单位2", "北部测试单位", "南部测试单位"], imageIndex, 16),
        "备注": `真实图片扩展测试样本-${imageIndex + 1}`,
      },
      annotations,
    };

    await fs.writeFile(path.join(outputDescriptions, `${stem}_desc.json`), `${JSON.stringify(nextDesc, null, 2)}\n`, "utf8");
  }

  const zip = new JSZip();
  await addDirectoryToZip(zip, outputDir);
  await fs.writeFile(zipPath, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));

  const summary = {
    sourceDir,
    outputDir,
    zipPath,
    images: imageFiles.length,
    objects: totalObjects,
    classes: classNames.length,
    classCoverage: Object.fromEntries([...classCoverage.entries()].map(([name, row]) => [name, { images: row.images.size, objects: row.objects }])),
    attributeCoverage: Object.fromEntries(Object.entries(attrCoverage).map(([key, values]) => [key, [...values].sort((a, b) => a.localeCompare(b, "zh-CN"))])),
  };
  await fs.writeFile(`${outputDir}.summary.json`, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
