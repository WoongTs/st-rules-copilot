import { normalizeIconKey, type DeviceIconTarget } from "../../../worker/src/device-appearance.ts";
import type { DeviceSummary } from "../types";

// Only visually checked static assets belong here; HTTP 200 alone is not evidence.
export const CATEGORY_ICON_KEYS: Readonly<Record<string, string>> = Object.freeze({
  AirConditioner: "oneui/airconditioner",
  AirPurifier: "oneui/oic.d.airpurifier",
  AirpurifyHumidifier: "oneui/x.com.st.d.airpurifyhumidifier",
  AirQualityDetector: "oneui/x.com.st.d.airqualitysensor",
  BathroomHeater: "oneui/x.com.st.d.bathroomheater",
  Battery: "oneui/x.com.st.d.battery",
  Bed: "oneui/x.com.st.d.bed",
  Bidet: "oneui/x.com.st.d.bidet",
  Blind: "oneui/oic.d.blind",
  BloodGlucoseMonitor: "oneui/x.com.st.d.bloodglucosemonitor",
  BloodPressureMonitor: "oneui/x.com.st.d.bloodpressuremonitor",
  BluetoothTracker: "oneui/x.com.st.d.tag",
  Bridges: "oneui/x.com.st.d.bridge",
  Button: "oneui/x.com.st.d.button",
  Camera: "oneui/oic.d.camera",
  CatToilet: "oneui/x.com.st.d.cattoilet",
  Charger: "oneui/x.com.st.d.charger",
  ClothingCareMachine: "oneui/x.com.st.d.steamcloset",
  CoffeeMaker: "oneui/x.com.st.d.coffeemaker",
  ContactSensor: "oneui/x.com.st.d.sensor.contact",
  Cooktop: "oneui/oic.d.cooktop",
  CubeRefrigerator: "oneui/x.com.st.d.cubebeverage",
  CurbPowerMeter: "oneui/x.com.st.d.energymeter",
  CyclingSensor: "oneui/x.com.st.d.cyclingsensor",
  Dehumidifier: "oneui/x.com.st.d.dehumidifier",
  DeliveryRobot: "oneui/x.com.st.d.deliveryrobot",
  Dishwasher: "oneui/oic.d.dishwasher",
  Door: "oneui/door",
  DoorBell: "oneui/oic.d.doorbell",
  Dryer: "oneui/oic.d.dryer",
  Earbuds: "published/earphone_buds_4",
  ElectricVehicleCharger: "oneui/x.com.st.d.electricvehiclecharger",
  Elevator: "oneui/x.com.st.d.elevator",
  Elliptical: "oneui/x.com.st.d.elliptical",
  EnvironmentSensor: "oneui/x.com.st.d.environmentsensor",
  Fan: "oneui/oic.d.fan",
  Faucet: "oneui/x.com.st.d.faucet",
  Feeder: "oneui/x.com.st.d.feeder",
  FitnessMat: "oneui/x.com.st.d.fitnessmat",
  Flashlight: "oneui/x.com.st.d.flashlight",
  FlowSensor: "oneui/x.com.st.d.flowsensor",
  GarageDoor: "oneui/oic.d.garagedoor",
  GasMeter: "oneui/x.com.st.d.gasMeter",
  GasValve: "oneui/x.com.st.d.gasvalve",
  HealthTracker: "oneui/x.com.st.d.healthtracker",
  Heatedmattresspad: "oneui/x.com.st.d.heatedmattresspad",
  HeatingCoolingMat: "oneui/x.com.st.d.heatingcoolingmat",
  HeatPump: "oneui/x.com.st.d.heatpump",
  HomeTheater: "oneui/home_theater",
  Hub: "oneui/x.com.st.d.hub",
  Humidifier: "oneui/x.com.st.d.humidifier",
  HumiditySensor: "oneui/x.com.st.d.sensor.humidity",
  IndoorCycle: "oneui/x.com.st.d.indoorcycle",
  IrRemote: "oneui/x.com.st.d.irblaster",
  Irrigation: "oneui/x.com.st.d.irrigation",
  KimchiRefrigerator: "oneui/oic.d.krefrigerator",
  KitchenHood: "oneui/x.com.st.d.hood",
  LeakSensor: "oneui/x.com.st.d.sensor.moisture",
  Light: "oneui/oic.d.light",
  LightSensor: "oneui/x.com.st.d.sensor.light",
  MedicalThermometer: "oneui/x.com.st.d.medicalthermometer",
  MicroFiberFilter: "oneui/x.com.st.d.microfiberfilter",
  Microwave: "oneui/oic.d.microwave",
  Mobile: "published/phone",
  MobilePresence: "oneui/x.com.st.d.mobile.presence",
  MotionSensor: "oneui/x.com.st.d.sensor.motion",
  MultiFunctionalSensor: "oneui/x.com.st.d.sensor.multifunction",
  MusicSystem: "oneui/x.com.st.d.musicsystem",
  NetworkAudio: "oneui/oic.d.networkaudio",
  Networking: "oneui/oic.d.networking",
  Oven: "oneui/oic.d.oven",
  PanicButton: "oneui/x.com.st.d.panicbutton",
  PetWaterDispenser: "oneui/x.com.st.d.petwaterdispenser",
  PhSensor: "oneui/x.com.st.d.sensor.ph",
  Pillow: "oneui/x.com.st.d.pillow",
  PlantGrower: "oneui/x.com.st.d.plantgrower",
  PowerMeasurementSensor: "oneui/x.com.st.d.energymeter",
  PresenceSensor: "oneui/x.com.st.d.sensor.presence",
  Printer: "oneui/oic.d.printer",
  Projector: "oneui/x.com.st.d.projector",
  Pump: "oneui/oic.d.pump",
  RainSensor: "oneui/x.com.st.d.rainsensor",
  Range: "oneui/oic.d.range",
  Receiver: "oneui/oic.d.receiver",
  Refrigerator: "oneui/oic.d.refrigerator",
  RemoteController: "oneui/x.com.st.d.remotecontroller",
  RiceCooker: "oneui/x.com.st.d.ricecooker",
  RobotCleaner: "oneui/oic.d.robotcleaner",
  Rower: "oneui/x.com.st.d.rower",
  Safe: "oneui/x.com.st.d.safe",
  ScaleToMeasureMassOfHumanBody: "oneui/x.com.st.d.scale",
  SetTop: "oneui/x.com.st.d.settop",
  Shade: "oneui/shade",
  ShoesCareMachine: "oneui/x.com.st.d.airdressershoes",
  Shower: "oneui/x.com.st.d.shower",
  Siren: "oneui/x.com.st.d.siren",
  SmartLock: "oneui/oic.d.smartlock",
  SmartMonitor: "oneui/x.com.st.d.monitor",
  SmartPlug: "oneui/oic.d.smartplug",
  SmokeDetector: "oneui/oic.d.smokedetector",
  SolarPanel: "oneui/x.com.st.d.solarPanel",
  SoundBar: "oneui/x.com.st.d.soundbar",
  SoundSensor: "oneui/x.com.st.d.sensor.sound",
  Speaker: "oneui/oic.d.speaker",
  StairClimber: "oneui/x.com.st.d.stairclimber",
  StepMachine: "oneui/x.com.st.d.stepmachine",
  StickVacuumCleaner: "oneui/x.com.st.d.stickcleaner",
  Storage: "oneui/x.com.st.d.storage",
  // Stove is a kitchen-appliance category; share the cooktop representative image.
  Stove: "oneui/oic.d.cooktop",
  Switch: "oneui/oic.d.switch",
  TagReader: "oneui/x.com.st.d.tagreader",
  Television: "oneui/oic.d.tv",
  TempHumiditySensor: "oneui/x.com.st.d.sensor.temphumidity",
  TempSensor: "oneui/x.com.st.d.sensor.temp",
  Thermostat: "oneui/oic.d.thermostat",
  Toilet: "oneui/x.com.st.d.toilet",
  TowelRack: "oneui/x.com.st.d.towelrack",
  Tracker: "oneui/oic.d.tracker",
  Treadmill: "oneui/x.com.st.d.treadmill",
  Vent: "oneui/x.com.st.d.vent",
  VoiceAssistance: "oneui/x.com.st.d.voiceassistance",
  Washer: "oneui/oic.d.washer",
  WaterFreezeDetector: "oneui/x.com.st.d.waterfreezedetector",
  WaterHeater: "oneui/x.com.st.d.waterheater",
  WaterPurifier: "oneui/x.com.st.d.waterpurifier",
  WaterValve: "oneui/oic.d.watervalve",
  WeatherStation: "oneui/x.com.st.d.weatherstation",
  WiFiRouter: "oneui/oic.d.wirelessrouter",
  Window: "oneui/window_h",
  WindowOpener: "oneui/x.com.st.d.windowopener",
  WineCellar: "oneui/x.com.st.d.winecellar",
  ZoneSensor: "oneui/x.com.st.d.zonesensor",
});

// Local aliases only. Device-supplied icon keys still use normalizeIconKey's oneui allowlist.
const PUBLISHED_ICON_URLS: Readonly<Record<string, string>> = Object.freeze({
  "published/earphone_buds_4": "https://app-asset.samsungiotcloud.com/assets/icons/published/earphone_buds_4/earphone_buds_4-universal-color-light@1x.png",
  "published/phone": "https://app-asset.samsungiotcloud.com/assets/icons/published/phone/phone-universal-color-light@1x.png",
});

export function resolveIconUrl(iconKey: string): string | undefined {
  if (Object.hasOwn(PUBLISHED_ICON_URLS, iconKey)) return PUBLISHED_ICON_URLS[iconKey];
  const key = normalizeIconKey(iconKey);
  return key ? `https://client.smartthings.com/icons/${key}` : undefined;
}

export function resolveDeviceIcon(device: DeviceSummary | undefined, componentId = "main"): string | undefined {
  const component = device?.components?.find(c => c.componentId === componentId);
  const main = device?.components?.find(c => c.componentId === "main");
  for (const candidate of component === main ? [component] : [component, main]) {
    if (!candidate) continue;
    const key = normalizeIconKey(candidate.iconKey);
    if (key) return key;
    // Generic subcomponent categories describe no distinct device appearance.
    if (candidate !== main && (candidate.category === "Other" || candidate.category === "Others")) continue;
    if (candidate.category) return Object.hasOwn(CATEGORY_ICON_KEYS, candidate.category) ? CATEGORY_ICON_KEYS[candidate.category] : undefined;
  }
}

export function resolveTargetsIcon(devices: ReadonlyMap<string, DeviceSummary>, targets: readonly DeviceIconTarget[]): string | undefined {
  if (!targets.length) return;
  const keys = targets.map(t => resolveDeviceIcon(devices.get(t.deviceId), t.componentId));
  return keys[0] && keys.every(key => key === keys[0]) ? keys[0] : undefined;
}

export function commandIconTargets(devices: unknown, componentId = "main"): DeviceIconTarget[] {
  return Array.isArray(devices) ? devices.filter((id): id is string => typeof id === "string" && !!id)
    .map(deviceId => ({ deviceId, componentId })) : [];
}
