# Steam 版の装備 mod 照合と補完

対象はパッチ 1.0.0、Steam build 27464856、抽出日 2026-12-18。
抽出した DAT、スキーマ、実行ファイル、ゲーム本体はリポジトリ外に置く。

## 再生成

Node 24 と [ggpk-explorer v1.17.8](https://github.com/juddisjudd/ggpk-explorer/releases/tag/v1.17.8)
の Windows x64 版を使用。今回の実行ファイルの SHA-256 は
`195a8a30e68912f7f0b5ff0299171dd550cd821e7f87bab6921bc4ee192e198a`。
[dat-schema](https://github.com/poe-tool-dev/dat-schema/releases) の schema.min.json を用意する。
今回のスキーマの SHA-256 は生成物の source.schema に記録した。
リポジトリのルートから PowerShell で実行する。作業ディレクトリとビルド番号は環境に合わせる。

```powershell
$work = "$env:TEMP/oddsforge-i18n/modaudit"
$steam = "C:/Program Files (x86)/Steam/steamapps/common/Path of Exile 2/Bundles2"
& "$work/ggpk.exe" export-tables --steam $steam --poe2 --schema "$work/schema.min.json" --flat --only "Mods,BaseItemTypes,Essences,EssenceMods,EssenceTargetItemCategories,ConquerorsCurrencyTypes,Tags,Stats,ModType,ModFamily,ItemClasses" --out "$work/tables" 2>&1 | Out-String
& "$work/ggpk.exe" export-data --steam $steam --poe2 --schema "$work/schema.min.json" --flat --only "mods,mods_by_base,base_items" --out "$work/semantic" 2>&1 | Out-String
node tools/oddsforge/audit.mjs $work 27464856 2026-12-18
node src/i18n/generate.mjs "$env:TEMP/oddsforge-i18n"
npx vitest run data/oddsforge
```

日本語対応表の入力は [既存の抽出手順](../../src/i18n/README.md) で準備する。
上流データ更新後に再生成し、対応表の差分を確認する。別パッチでは適用しない。
上流が重みを確定したティアは補完しない。同一パッチでも名前、必要レベル、
範囲、ファミリー、接頭・接尾が変わった場合は既存の拒否処理に戻る。
同一パッチで標本だけが変わった場合も再生成が必要。
Web、MCP の読み取りと計算 Worker、これを使うチャットが同じ apply.ts を通る。
上流のデータやエンジン単独の loadShippedPatch はそのまま残す。

## 読み方

- weights.json の counts は ITEM の PREFIX/SUFFIX にある SpawnWeight の**要素数**。
  対象は装備55行。Tablet 3行は別ドメイン。タグ列の最初の一致で付与可否を判定し、
  対象124ティアはいずれも1、GenerationWeight は空。0/1 以外が出た場合は
  自動推定を止め、重みの単位を再検討する。
- estimates は mod ID とクライアント ID の対応表。元の同じ装備プールかつ同じ側、
  必要 ilvl 差5以内の通常ティアで、ルーンと placeholder を除き重みが1を超えるものが標本。
  n が5未満なら weight は null のまま。偶数件では中央2値の平均を取る。
  inferred は標本のうち既に推定だった件数。min と max は標本の幅で、信頼区間ではない。
  全124件中23件では標本全体が推定。両手剣9ティアも該当し、実測精度は不明。
- abyss.json は UNVEILED 専用の追加対応表。属性タグに対する先行する重み0を除外として扱う。
  既存の冒涜の仮定（tools/refresh/apply_pools.mjs の 2500）を明記して適用し、
  全ファミリーとボスタグを保持する。既存行の削除や付与条件の修正は行わない。
- missing.json の missing は [ベース, 通貨, クライアントID, 保留理由]。
  通常抽選の差分が出た場合は [ベース, normal, クライアントID]。今回の通常差分は0。
  エッセンスは EssenceMods を対象クラスと通貨名、既存 codes で照合する。
  codes が無い既存通貨は効果が一致するかまでは確定できない。
  conditional-outcome は the Infinite 150行と Enhancement 15行。
  複数候補に対する最終選択条件・抽選率が不明で、個別指定で確定付与できるとは扱わない。
  tier-code-conflict は Crest_Shields の Greater Essence of the Body で、既存 IncreasedLife7 と
  クライアント IncreasedLife8 が競合する。unmapped-force は Foci の Essence of Hysteria。
  対応する付与 ID と価格キーが現行の上流データになく、無料や別通貨として登録しない。
- impaling は SENTINEL の of Blood と武器用 Bloodmark の照合。対象は dagger と sword、
  必要レベル65。ConquerorsCurrencyTypes の武器用 Bloodmark は Bloodvial of Komaki。
  weaponRange は local_+%_weapon_range の各行と BaseItemTypes の直接参照。
  Greatsword の25%はベース固有で、既存の画像生成時の implicit 表にも収録済み。
  固定 implicit、汚染、ユニーク、Bloodmark は通常プールに含めない。
