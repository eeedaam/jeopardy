import type { JeopardyGame } from '../types/game';

interface PrintAnswerKeyProps {
  game: JeopardyGame;
}

export function PrintAnswerKey({ game }: PrintAnswerKeyProps) {
  return (
    <div className="print-only">
      <h1 style={{ fontSize: '24px', fontWeight: 800, borderBottom: '2px solid #111', paddingBottom: '8px', marginBottom: '20px' }}>
        {game.title || 'Jeopardy'} — Host Answer Key
      </h1>
      {game.categories.map((cat, cIdx) => (
        <div key={`print-cat-${cIdx}`} className="print-category-block">
          <h2 style={{ fontSize: '16px', fontWeight: 700, background: '#f0f0f0', padding: '6px 10px', marginBottom: '8px' }}>
            {cat.title || `Category ${cIdx + 1}`}
          </h2>
          {cat.clues.map((clue, rIdx) => (
            <div
              key={`print-clue-${cIdx}-${rIdx}`}
              style={{ marginBottom: '8px', paddingLeft: '10px', borderBottom: '1px solid #e5e5e5', paddingBottom: '6px' }}
            >
              <strong>
                {clue.pts}
                {clue.dd ? ' (Daily Double)' : ''}:
              </strong>{' '}
              {clue.q || '(No clue entered)'}
              <br />
              <em>Response:</em> {clue.a || '(No response entered)'}
            </div>
          ))}
        </div>
      ))}
      {game.finalJeopardy.enabled && (
        <div className="print-category-block">
          <h2 style={{ fontSize: '16px', fontWeight: 700, background: '#f0f0f0', padding: '6px 10px', marginBottom: '8px' }}>
            Final Jeopardy: {game.finalJeopardy.category || 'Final Round'}
          </h2>
          <div style={{ paddingLeft: '10px' }}>
            <strong>Clue:</strong> {game.finalJeopardy.q || '(No clue entered)'}
            <br />
            <em>Response:</em> {game.finalJeopardy.a || '(No response entered)'}
          </div>
        </div>
      )}
    </div>
  );
}
