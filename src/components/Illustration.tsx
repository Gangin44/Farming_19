export function Illustration({compact=false}:{compact?:boolean}){
  return <svg className={compact?'person':'art'} role="img" aria-label="노트북으로 진로를 탐색하는 학생" viewBox={compact?'102 80 280 265':'0 0 480 390'} fill="none">
    {!compact&&<>
      <path fill="#e7e6ff" d="M39 263C-8 154 114 98 187 70S376 4 429 121s-23 223-138 235S78 357 39 263"/>
      <path d="M44 329h389" stroke="#292750" strokeWidth="5" strokeLinecap="round"/>
      <path d="M82 290Q29 262 57 236q17-9 25 54Q73 210 104 222q21 8-22 68Q132 243 124 270q-6 20-42 20" fill="#288f78"/>
      <path d="M58 285h52l-6 42H65Z" fill="#ffbd66"/>
      <path d="M365 312h59v15h-59z" fill="#554ecf"/><path d="M378 295h54v16h-54z" fill="#ff9e83"/>
    </>}
    <path fill="#272346" d="M213 168c-16-42 11-74 50-69 53-19 77 31 66 79-6 31 42 43 23 83s-119 24-124-5z"/>
    <path d="M187 327q5-106 64-116l38-4q73 4 81 103 0 17-18 17z" fill="#ffae49"/>
    <path d="M252 202v19c0 19 43 13 43-4l-9-36z" fill="#f49d81"/>
    <path d="M216 149c-6 58 22 77 54 59 12-7 18-18 20-31 19 5 28-25 6-21-18 2-39-15-42-30-7 15-23 24-38 23" fill="#ffd0af"/>
    <path stroke="#262246" strokeWidth="5" strokeLinecap="round" d="M226 164v4m29-4v4"/>
    <path d="M236 185q6 6 13-1" stroke="#823b43" strokeWidth="3" strokeLinecap="round"/>
    <ellipse cx="266" cy="179" rx="9" ry="5" fill="#f69880"/>
    <path d="m317 263 7 28-31 12" stroke="#ca6626" strokeWidth="4" strokeLinecap="round"/>
    <path d="M335 324h-57q-12-26 23-25l31 8z" fill="#ffd0af"/>
    <path fill="#373266" d="M124 236q-2-8 6-8h125q8 0 10 8l22 78h38q9 0 8 12H151z"/>
    <path fill="#6863cf" d="M124 236q-2-8 6-8h118q8 0 10 8l22 78H147z"/>
    <circle cx="201" cy="272" r="8" fill="#f6f5ff"/>
  </svg>;
}