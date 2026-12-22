# 御朱印コレクションアプリ - ドキュメント

**コンセプト**: 「集めるたび、地図があなたの旅になる。」

## ディレクトリ構成

```
docs/
├── README.md                  # このファイル
├── product/                   # プロダクト企画関連
│   ├── direction.md           # ★ プロダクト方針 v2（2026-08 決定、現行の唯一のソース）
│   ├── product-overview.md    # プロダクト概要
│   ├── requirements.md        # 要件定義
│   ├── market-analysis.md     # 競合・市場分析
│   ├── monetization.md        # 収益化（⚠ 旧方針。direction.md で置き換え済み）
│   └── user-research.md       # ユーザーリサーチ
├── technical/                 # 技術設計関連
│   └── tech-design.md         # 技術スタック・DB設計
├── design/                    # UI/UX設計関連
│   ├── ui-design.md           # UI設計 v6（画面仕様・遷移フロー）
│   └── stitch.md              # Stitchデザインデータの取り込みガイド
├── project/                   # プロジェクト管理
│   ├── release-guide.md       # App Store / Google Play リリース手順
│   ├── store-account-setup.md # 開発者アカウントの確認・登録・EAS 連携手順
│   ├── store-metadata.md      # ストア掲載メタデータ（確定版）
│   ├── in-app-event.md        # App 内イベント（初詣）を出せるか・文と画像の案
│   ├── roadmap.md             # ⚠ 旧ロードマップ（direction.md で置き換え済み）
│   ├── growth-metrics-routine.md # ルーティンから growth-metrics（グロースの集計）を呼ぶ手順
│   ├── ig-shrine-watch.md     # Instagram で関わってくれた寺社の公式を、アプリに足す（定期の確かめ・#330）
│   └── development-workflow.md # 開発ワークフロー
├── ops/                       # ★ 運用の引き継ぎ（2026-10-17。Instagram・App Store・集客・履歴。入口は ops/README.md）
└── issues/                    # Issue別詳細設計
    └── README.md              # Issue設計ドキュメントの運用ガイド
```

## ドキュメントステータス

| ドキュメント        | ステータス               |
| ------------------- | ------------------------ |
| プロダクト概要      | 完了                     |
| 要件定義            | 完了                     |
| 技術設計            | 完了                     |
| 競合・市場分析      | 完了                     |
| 収益化              | 完了                     |
| UI設計 v6           | 完了                     |
| Stitchデザイン      | 取り込み予定             |
| ユーザーリサーチ    | 未完了（ヒアリング待ち） |
| TODO / ロードマップ | 進行中                   |
| 開発ワークフロー    | 完了                     |

## Stitchデザインデータについて

UIデザインは [Stitch](https://stitch.withgoogle.com/) で作成しています。

- **設計ドキュメント**: `docs/design/ui-design.md` に画面仕様・遷移フローを記載
- **デザインデータ取り込み**: Stitch MCPを使用して実装コード側（`src/`）に直接取り込む

詳細は [docs/design/stitch.md](./design/stitch.md) を参照してください。

## Issue別詳細設計について

`docs/issues/` ディレクトリには、Issue単位でClaude Codeとやりとりして作成した詳細設計ドキュメントを格納します。

運用フローについては [docs/issues/README.md](./issues/README.md) を参照してください。

## 開発ワークフローについて

TDD（テスト駆動開発）と仕様駆動開発を組み合わせた開発フローを採用しています。

- **Phase 1**: 探索・計画 (Plan Mode)
- **Phase 2**: TDD実装 (Red → Green → Refactor)
- **Phase 3**: CI/CD (Husky + GitHub Actions)

詳細は [docs/project/development-workflow.md](./project/development-workflow.md) を参照してください。
