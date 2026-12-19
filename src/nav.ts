export type Tab = 'home' | 'stock' | 'add' | 'history';

/** 画面状態。ルーティングライブラリは使わず、この値で画面を切り替える */
export type View = { tab: Tab; overlay?: { kind: 'detail' | 'edit'; id: string } };

export interface Nav {
  goTab: (tab: Tab) => void;
  openDetail: (id: string) => void;
  openEdit: (id: string) => void;
  back: () => void;
}
