/**
 * The second source of cover pictures: libretro-thumbnails (https://github.com/libretro-thumbnails), the box art
 * RetroArch shows. The cover links of OpenVGDB lead mostly to GameFAQs, which refuses automated requests (HTTP 403),
 * so when the link of the database does not give a picture the same game is looked up there. Its pictures are named
 * after the No-Intro / Redump names — the extensionless file names of OpenVGDB — so the game found in OpenVGDB names
 * the picture: `<repository>/master/Named_Boxarts/<name>.png`.
 */

const BASE = 'https://raw.githubusercontent.com/libretro-thumbnails';

/** The libretro-thumbnails repository of each OpenVGDB system (`SYSTEMS.systemShortName`). */
export const LIBRETRO_REPOS: Readonly<Record<string, string>> = {
  NES: 'Nintendo_-_Nintendo_Entertainment_System',
  FDS: 'Nintendo_-_Family_Computer_Disk_System',
  SNES: 'Nintendo_-_Super_Nintendo_Entertainment_System',
  GB: 'Nintendo_-_Game_Boy',
  GBC: 'Nintendo_-_Game_Boy_Color',
  GBA: 'Nintendo_-_Game_Boy_Advance',
  N64: 'Nintendo_-_Nintendo_64',
  NDS: 'Nintendo_-_Nintendo_DS',
  VB: 'Nintendo_-_Virtual_Boy',
  MD: 'Sega_-_Mega_Drive_-_Genesis',
  '32X': 'Sega_-_32X',
  SMS: 'Sega_-_Master_System_-_Mark_III',
  SG1000: 'Sega_-_SG-1000',
  GG: 'Sega_-_Game_Gear',
  SCD: 'Sega_-_Mega-CD_-_Sega_CD',
  Saturn: 'Sega_-_Saturn',
  PSX: 'Sony_-_PlayStation',
  PSP: 'Sony_-_PlayStation_Portable',
  PCE: 'NEC_-_PC_Engine_-_TurboGrafx_16',
  SuperGrafx: 'NEC_-_PC_Engine_SuperGrafx',
  PCECD: 'NEC_-_PC_Engine_CD_-_TurboGrafx-CD',
  NGP: 'SNK_-_Neo_Geo_Pocket',
  NGPC: 'SNK_-_Neo_Geo_Pocket_Color',
  WonderSwan: 'Bandai_-_WonderSwan',
  'WonderSwan Color': 'Bandai_-_WonderSwan_Color',
  '2600': 'Atari_-_2600',
  '5200': 'Atari_-_5200',
  '7800': 'Atari_-_7800',
  Lynx: 'Atari_-_Lynx',
  Jaguar: 'Atari_-_Jaguar',
  ColecoVision: 'Coleco_-_ColecoVision',
  Intellivision: 'Mattel_-_Intellivision',
  Vectrex: 'GCE_-_Vectrex',
  '3DO': 'The_3DO_Company_-_3DO',
  MSX: 'Microsoft_-_MSX',
  MSX2: 'Microsoft_-_MSX2',
};

/** libretro replaces these characters of a game name with "_" in its file names. */
export const thumbnailName = (name: string): string => name.replace(/[&*/:`<>?\\|"]/g, '_');

/** The box art URL of a game in libretro-thumbnails, or null for a system it does not cover. */
export function libretroCoverUrl(system: string | null, romName: string | null): string | null {
  const repo = system ? LIBRETRO_REPOS[system] : undefined;
  if (!repo || !romName) return null;
  return `${BASE}/${repo}/master/Named_Boxarts/${encodeURIComponent(thumbnailName(romName))}.png`;
}

/** Version tags ("(v1.0)", "(Rev 1)", "(Rev A)") that newer No-Intro / Redump names — and so libretro — often lack. */
const VERSION_TAG = /\s*\((?:v\d+(?:\.\d+)*[a-z]?|Rev [0-9A-Z]+)\)/gi;

/**
 * The libretro-thumbnails URLs to try for a ROM: its name as OpenVGDB has it, then without its version tags
 * ("Metal Gear Solid (USA) (Disc 1) (v1.0)" is "Metal Gear Solid (USA) (Disc 1)" there).
 */
export function libretroCoverUrls(system: string | null, romName: string | null): string[] {
  if (!romName) return [];
  const names = [romName, romName.replace(VERSION_TAG, '').trim()];
  return [...new Set(names.map((name) => libretroCoverUrl(system, name)).filter((url): url is string => url !== null))];
}

/**
 * Some pictures of the repositories are git symbolic links (the discs of a game share one picture): the raw file is
 * then the name of the real picture ("Metal Gear Solid (USA).png"). The URL of that picture, or null when `body` is
 * not such a link.
 */
export function followThumbnailLink(url: string, body: Buffer): string | null {
  if (body.length > 300 || body.subarray(0, 8).includes(0x89)) return null;
  const target = body.toString('utf8').trim();
  if (!/^[^/\\\n]+\.png$/i.test(target)) return null;
  return `${url.slice(0, url.lastIndexOf('/') + 1)}${encodeURIComponent(target)}`;
}
