import Dialog from './Dialog.jsx';

export default function WelcomeHint({ lang, theme, onSetLang, onSetTheme, onDismiss, onOpenGuide, onOpenSettings }) {
  const ja = lang === 'ja';
  const title = ja ? 'LOOMへようこそ！' : 'Welcome to LOOM!';
  const steps = ja ? [
    ['タグを選ぶ', '「作風」から好きな絵柄を選びます。もう一度押すと外せます。'],
    ['言葉を足す', '「タグ検索」で青髪などを探せます。細かな色や素材は「ツール」のメーカーで指定できます。'],
    ['コピーして使う', '画面下のプロンプトを確認し、COPYで画像生成ツールに貼り付けます。'],
  ] : [
    ['Choose a tag', 'Pick a style in the editor. Press a tag again to remove it.'],
    ['Add details', 'Search for tags like blue hair. Open Tools to combine colors or materials with individual features.'],
    ['Copy your prompt', 'Check the prompt at the bottom. Press COPY, then paste it into your image generator.'],
  ];
  const switches = [
    [lang, onSetLang, [['ja', '日本語'], ['en', 'English']]],
    [theme, onSetTheme, [['light', ja ? '☀️ ライト' : '☀️ Light'], ['dark', ja ? '🌙 ダーク' : '🌙 Dark']]],
  ];
  return (
    <Dialog label={title} onClose={onDismiss}>
      <section className="flex flex-col min-h-0 w-full max-w-[30rem] rounded-2xl bg-surface border border-line shadow-2xl overflow-hidden">
        <div className="overflow-y-auto px-4 pt-5 pb-3 sm:px-6 sm:pt-6">
          <h1 className="text-xl font-bold text-fg">🧵 {title}</h1>
          <div className="flex flex-wrap gap-2 my-4">
            {switches.map(([value, choose, options]) => (
              <div key={options[0][0]} className="inline-flex border border-line rounded-lg bg-surfalt p-0.5">
                {options.map(([id, text]) => (
                  <button key={id} aria-pressed={value === id} onClick={() => choose(id)}
                    className="rounded-md text-xs px-3 py-1.5 text-muted aria-pressed:bg-surface aria-pressed:text-accent aria-pressed:shadow-sm aria-pressed:font-bold">
                    {text}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <ol className="space-y-3">
            {steps.map(([name, body], i) => (
              <li key={i} className="flex gap-3">
                <span className="w-6 h-6 shrink-0 rounded-full bg-tint-accent text-accent text-center text-sm leading-6 font-bold">{i + 1}</span>
                <div>
                  <h2 className="text-sm text-fg font-bold">{name}</h2>
                  <p className="mt-1 text-[0.8125rem] text-muted leading-relaxed">{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="bg-surfalt rounded-lg p-3 mt-4 text-xs text-fg leading-relaxed">
            {ja ? 'タグにマウスを重ねるか、スマホで長押しすると、説明のあるタグは意味を読めます。' : 'Hover or long-press a tag to read its description when available.'}
          </p>
          <p className="mt-3 text-xs text-muted">{ja ? 'このブラウザに自動保存します。ログインは不要です。' : 'Changes save automatically in this browser. No sign-in needed.'}</p>
          <details className="mt-2 text-xs text-muted leading-relaxed">
            <summary className="cursor-pointer text-accent py-1">{ja ? '同期・おまかせ生成・AI機能・お問い合わせ' : 'Sync, random generation, AI features and support'}</summary>
            <p className="my-2">{ja ? 'Googleでログインすると別の端末と同期できます。LINEやXの中でログインに失敗したら、SafariやChromeで開いてください。' : 'Sign in with Google to sync devices. If sign-in fails inside another app, try Safari or Chrome.'}</p>
            <p>{ja ? '🎲 おまかせでキャラを自動生成できます。AIの文章整形・タグ提案・画像解析にはAPIキーを使います。' : 'Use 🎲 Random to create a character. AI polishing, tag suggestions and image analysis require an API key.'}</p>
            <div className="flex flex-wrap gap-3 mt-2 text-accent underline">
              <button onClick={onOpenSettings}>{ja ? 'API設定' : 'API settings'}</button>
              <a href="https://x.com/prompt_loom" target="_blank" rel="noopener noreferrer">@prompt_loom</a>
              <a href="https://buymeacoffee.com/prompt_loom" target="_blank" rel="noopener noreferrer">Buy Me a Coffee</a>
            </div>
          </details>
        </div>
        <div className="flex items-center gap-3 border-t border-line p-4 shrink-0">
          <button onClick={onOpenGuide} className="text-accent text-[0.8125rem] px-2 py-2">{ja ? '使い方ガイド' : 'Full guide'}</button>
          <button data-initial-focus onClick={onDismiss} className="flex-1 rounded-lg bg-[#3155c5] text-white text-sm font-bold p-3">
            {ja ? 'わかった！始める →' : "Got it, let's go →"}
          </button>
        </div>
      </section>
    </Dialog>
  );
}
