import { afterEach, expect, it, vi } from "vitest";
import { SmartThingsClient } from "../src/smartthings";
import type { Env } from "../src/types";

afterEach(() => vi.restoreAllMocks());

it("keeps public inventory unchanged and adds only minimal display metadata when opted in", async () => {
  const calls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url.pathname);
    if (url.pathname === "/v1/devices") return Response.json({items:[{deviceId:"d",label:"Device",components:[{
      id:"main",capabilities:[{id:"switch",version:1}],icon:"oneui/airconditioner",
      categories:[{name:"AirConditioner",categoryType:"manufacturer"}],possibleIcons:["not exposed"]}]}]});
    if (url.pathname === "/v1/rules") return Response.json({items:[{id:"r",name:"Rule",actions:[{command:{devices:["d"],commands:[{command:"on"}]}}]}]});
    throw Error("Unexpected extra request");
  });
  const client = new SmartThingsClient({SMARTTHINGS_API_BASE:"https://smartthings.test/v1"} as Env,"synthetic-test-token");
  const [publicDevice] = await client.listDevices();
  expect(publicDevice.components).toEqual([{componentId:"main",capabilities:["switch"],capabilityVersions:{switch:1}}]);
  const [localDevice] = await client.listDevices(undefined,true);
  expect(localDevice.components).toEqual([{...publicDevice.components![0],iconKey:"oneui/airconditioner",category:"AirConditioner"}]);
  const [publicRule] = await client.listRules("home");
  expect(publicRule).not.toHaveProperty("iconTarget");
  expect(publicRule).not.toHaveProperty("actions");
  const [localRule] = await client.listRules("home",true);
  expect(localRule).toEqual({...publicRule,iconTarget:{deviceId:"d",componentId:"main"}});
  expect(calls).toEqual(["/v1/devices","/v1/devices","/v1/rules","/v1/rules"]);
});
