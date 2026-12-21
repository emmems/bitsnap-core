declare const __BITSNAP_CORE_VERSION__: string | undefined;

export const SDK_NAME = "bitsnap-core";
export const SDK_VERSION: string =
  typeof __BITSNAP_CORE_VERSION__ === "string"
    ? __BITSNAP_CORE_VERSION__
    : "0.2.0";
