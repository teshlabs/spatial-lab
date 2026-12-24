// The speaker setups a song can be mixed for. The engine has the positions and the order of the
// channels (engine/space/layout.h); here are the names, and what a WAV file says of each.
import type { Layout } from './audio/engine.ts';

export interface Setup {
  name: string;
  channels: number;
  /** WAVE_FORMAT_EXTENSIBLE's channel mask; 0 where it cannot say the order, which `order` does. */
  mask: number;
  order: string;
}

const HEIGHTS = 'Ltf Rtf Ltr Rtr';
const FLOOR = 'L R C LFE Lrs Rrs Lss Rss';

export const SETUPS: Record<Layout, Setup> = {
  free: { name: 'Headphones', channels: 2, mask: 0x3, order: 'L R' },
  stereo: { name: 'Stereo', channels: 2, mask: 0x3, order: 'L R' },
  quad: { name: 'Quad', channels: 4, mask: 0x33, order: 'L R Ls Rs' },
  '5.1': { name: '5.1', channels: 6, mask: 0x3f, order: 'L R C LFE Ls Rs' },
  '5.1.2': { name: '5.1.2', channels: 8, mask: 0x503f, order: 'L R C LFE Ls Rs Ltm Rtm' },
  '5.1.4': { name: '5.1.4', channels: 10, mask: 0x2d03f, order: `L R C LFE Ls Rs ${HEIGHTS}` },
  '7.1': { name: '7.1', channels: 8, mask: 0x63f, order: FLOOR },
  '7.1.2': { name: '7.1.2', channels: 10, mask: 0x563f, order: `${FLOOR} Ltm Rtm` },
  '7.1.4': { name: '7.1.4', channels: 12, mask: 0x2d63f, order: `${FLOOR} ${HEIGHTS}` },
  '9.1.4': { name: '9.1.4', channels: 14, mask: 0, order: `${FLOOR} ${HEIGHTS} Lw Rw` },
  '9.1.6': { name: '9.1.6', channels: 16, mask: 0, order: `${FLOOR} ${HEIGHTS} Lw Rw Ltm Rtm` },
  'auro-9.1': { name: 'Auro-3D 9.1', channels: 10, mask: 0x2d03f, order: 'L R C LFE Ls Rs HL HR HLs HRs' },
  'auro-11.1': { name: 'Auro-3D 11.1', channels: 12, mask: 0x2f83f, order: 'L R C LFE Ls Rs HL HC HR T HLs HRs' },
  '22.2': {
    name: '22.2',
    channels: 24,
    mask: 0,
    order: 'FL FR FC LFE1 BL BR FLc FRc BC LFE2 SiL SiR TpFL TpFR TpFC TpC TpBL TpBR TpSiL TpSiR TpBC BtFC BtFL BtFR',
  },
};

/** The setup of a song's file for speakers: a song for headphones has none of its own. */
export const fileSetup = (layout: Layout): Setup => SETUPS[layout === 'free' ? '7.1.4' : layout];

/** As a list offers them: smallest first. */
export const ORDER: Layout[] = [
  'free', 'stereo', 'quad', '5.1', '5.1.2', '5.1.4', '7.1', '7.1.2', '7.1.4', '9.1.4', '9.1.6', 'auro-9.1', 'auro-11.1', '22.2',
];
