import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Clock,
  Coins,
  Crown,
  Flame,
  Hammer,
  Lock,
  Shield,
  Swords,
  Zap,
} from 'lucide-react';

interface Chapter {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  icon: typeof BookOpen;
  accent: string;
  content: React.ReactNode;
}

const CHAPTERS: Chapter[] = [
  {
    id: 'basics',
    number: '01',
    title: 'Board Basics & How to Play',
    subtitle: 'Dots, lines, claiming homes, and flexible 3×3 to 20×20 grids.',
    icon: BookOpen,
    accent: 'text-teal-300',
    content: (
      <div className="space-y-5 text-sm text-slate-300 leading-relaxed">
        <p>
          <strong className="text-white">Tetragon</strong> is a competitive turn-based strategy game built on Dots & Boxes—deepened with
          multiplied <strong className="text-amber-300">Premium Homes</strong>, tactical <strong className="text-white">Power-Ups</strong>,
          a <strong className="text-white">Double-Cross chain meta</strong>, and flexible board sizes from{' '}
          <strong className="text-teal-300">3×3 (9 homes)</strong> all the way up to{' '}
          <strong className="text-teal-300">20×20 (400 homes, 840 lines)</strong>.
        </p>

        <div className="grid sm:grid-cols-2 gap-3">
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-semibold text-white">1. Take Turns Drawing One Line</h4>
            <p className="text-xs text-slate-400">
              On your turn, tap any empty horizontal or vertical segment connecting two adjacent dots. You have 30 seconds per turn (or 15s on
              Blitz gauntlet stages).
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-semibold text-white">2. Complete a Square to Claim a Home</h4>
            <p className="text-xs text-slate-400">
              Drawing the 4th wall of any box claims that home immediately, adds its point value to your score, and grants you an{' '}
              <strong className="text-teal-300">extra turn</strong>.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-semibold text-white">3. Double Captures Count Both</h4>
            <p className="text-xs text-slate-400">
              If a single shared wall closes two neighboring homes at once, you claim both homes simultaneously and score their combined value.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-semibold text-white">4. Finish the Board & Win</h4>
            <p className="text-xs text-slate-400">
              When every home is claimed, the player with the highest total points wins. If scores are tied,{' '}
              <strong className="text-amber-300">Sudden Death Overtime</strong> begins automatically so no draws are possible.
            </p>
          </div>
        </div>

        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Board Size Guide (3×3 – 20×20)</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left font-mono tabular-nums">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 pr-4">Grid</th>
                  <th className="py-2 pr-4">Homes</th>
                  <th className="py-2 pr-4">Total Lines</th>
                  <th className="py-2">Best For</th>
                </tr>
              </thead>
              <tbody className="text-slate-200 divide-y divide-slate-800/60">
                <tr>
                  <td className="py-2 pr-4">3×3 – 4×4</td>
                  <td className="py-2 pr-4">9 – 16</td>
                  <td className="py-2 pr-4">24 – 40</td>
                  <td className="py-2 font-sans text-slate-400">Quick 2-minute duels & learning double-crosses</td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">5×5 – 8×8</td>
                  <td className="py-2 pr-4">25 – 64</td>
                  <td className="py-2 pr-4">60 – 144</td>
                  <td className="py-2 font-sans text-slate-400">Classic ranked & competitive strategy</td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">9×9 – 14×14</td>
                  <td className="py-2 pr-4">81 – 196</td>
                  <td className="py-2 pr-4">180 – 420</td>
                  <td className="py-2 font-sans text-slate-400">Long multi-chain warfare & endurance</td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 text-teal-300">15×15 – 20×20</td>
                  <td className="py-2 pr-4">225 – 400</td>
                  <td className="py-2 pr-4">480 – 840</td>
                  <td className="py-2 font-sans text-slate-400">Expert marathon boards with huge comebacks</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'scoring',
    number: '02',
    title: 'Premium Homes & Streak Fire',
    subtitle: 'Why one golden box can be worth five normal squares.',
    icon: Flame,
    accent: 'text-amber-300',
    content: (
      <div className="space-y-5 text-sm text-slate-300 leading-relaxed">
        <p>
          In classic Dots & Boxes every square is worth 1 point. In Tetragon, <strong className="text-white">10%–20% of homes</strong> are
          deterministically selected from the match seed as <strong className="text-amber-300">Premium Homes</strong> and revealed simultaneously
          at match start.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 text-center">
            <div className="text-xl font-bold text-slate-200">1×</div>
            <div className="text-[11px] font-sans text-slate-400 mt-1">Standard Home</div>
          </div>
          <div className="bg-[#0B1220] border border-amber-500/30 rounded-xl p-4 text-center">
            <div className="text-xl font-bold text-amber-300">2×</div>
            <div className="text-[11px] font-sans text-slate-400 mt-1">Common Premium (~60%)</div>
          </div>
          <div className="bg-[#0B1220] border border-amber-500/50 rounded-xl p-4 text-center">
            <div className="text-xl font-bold text-amber-300">3×</div>
            <div className="text-[11px] font-sans text-slate-400 mt-1">Rare Premium (~30%)</div>
          </div>
          <div className="bg-[#0B1220] border border-amber-400/70 rounded-xl p-4 text-center">
            <div className="text-xl font-bold text-amber-200">5×</div>
            <div className="text-[11px] font-sans text-slate-400 mt-1">Apex Premium (~10%)</div>
          </div>
        </div>

        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-2">
          <h4 className="font-semibold text-white flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400" /> Home Streak Fire Mechanic
          </h4>
          <p className="text-xs text-slate-300">
            Claiming at least one home on <strong className="text-white">3 consecutive turns</strong> ignites <strong className="text-amber-300">Streak Fire</strong>:
          </p>
          <ul className="text-xs text-slate-400 list-disc list-inside space-y-1">
            <li>Grants <strong className="text-teal-300">+50% bonus rank points</strong> when the match ends.</li>
            <li>Awards <strong className="text-teal-300">1 random Power-Up</strong> on victory.</li>
            <li>Your streak resets if you go 3 consecutive turns without claiming a home.</li>
          </ul>
        </div>
      </div>
    ),
  },
  {
    id: 'strategy',
    number: '03',
    title: 'How to Win: Chains & Double-Cross',
    subtitle: 'Master the endgame parity rule that separates masters from rookies.',
    icon: Crown,
    accent: 'text-teal-300',
    content: (
      <div className="space-y-5 text-sm text-slate-300 leading-relaxed">
        <p>
          Winning Dots & Boxes is rarely about who draws the most early lines—it is about{' '}
          <strong className="text-white">who avoids being forced to give away the first long chain</strong>, and knowing when to execute a{' '}
          <strong className="text-amber-300">Double-Cross sacrifice</strong>.
        </p>

        {/* Inline SVG mini-diagram showing a 3-home chain */}
        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-center gap-5">
          <svg viewBox="0 0 220 90" className="w-56 shrink-0" role="img" aria-label="Double-cross 3-box chain diagram">
            <line x1="20" y1="20" x2="200" y2="20" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
            <line x1="20" y1="70" x2="200" y2="70" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
            <line x1="20" y1="20" x2="20" y2="70" stroke="#2DD4BF" strokeWidth="4" strokeLinecap="round" />
            <line x1="140" y1="20" x2="140" y2="70" stroke="#F59E0B" strokeWidth="4" strokeDasharray="5 4" strokeLinecap="round" />
            <line x1="200" y1="20" x2="200" y2="70" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
            <rect x="26" y="26" width="48" height="38" rx="4" fill="rgba(45,212,191,0.16)" />
            <text x="50" y="49" textAnchor="middle" fill="#2DD4BF" fontSize="11" fontWeight="700">1</text>
            <text x="110" y="49" textAnchor="middle" fill="#FDE68A" fontSize="10" fontWeight="700">GIVE</text>
            <text x="170" y="49" textAnchor="middle" fill="#FDE68A" fontSize="10" fontWeight="700">2</text>
            {[20, 80, 140, 200].map((x) => (
              <React.Fragment key={x}>
                <circle cx={x} cy={20} r="4" fill="#E6EDF7" />
                <circle cx={x} cy={70} r="4" fill="#E6EDF7" />
              </React.Fragment>
            ))}
          </svg>
          <div className="space-y-2 text-xs">
            <h4 className="font-bold text-white text-sm">The Double-Cross Trap</h4>
            <p className="text-slate-300">
              When capturing a chain of 3 or more boxes, <strong>do not always take the last two!</strong> Place the dashed gold line to sacrifice
              the final 2 boxes. Your opponent takes them—and is then forced right back to <em>open the next bigger chain for you</em>.
            </p>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <div className="text-teal-300 font-bold">Rule 1: Never Draw Wall #3 Early</div>
            <p className="text-slate-400">
              A box with 2 walls already placed is dangerous. Drawing its 3rd wall hands your opponent an immediate capture and extra turn.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <div className="text-amber-300 font-bold">Rule 2: Control Chain Parity</div>
            <p className="text-slate-400">
              Count the number of long chains (length ≥ 3). With <em>n</em> long chains remaining, expert players execute roughly ⌊n/2⌋ double-crosses.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <div className="text-rose-300 font-bold">Rule 3: Prioritize 3× & 5× Chains</div>
            <p className="text-slate-400">
              Unlike classic games, sacrificing two 1× boxes to force open a chain containing a <strong className="text-amber-300">5× Premium Home</strong>{' '}
              creates a massive +3 to +8 point swing.
            </p>
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'powerups',
    number: '04',
    title: 'Power-Ups & Server Rules',
    subtitle: 'Bring up to 2 power-ups per match—all validated server-side.',
    icon: Hammer,
    accent: 'text-amber-300',
    content: (
      <div className="space-y-5 text-sm text-slate-300 leading-relaxed">
        <p>
          Power-ups are earned through <strong className="text-white">Daily Gauntlets</strong>, <strong className="text-white">Home Streaks</strong>,
          or bought with earned <strong className="text-amber-300">Line Coins</strong> (never directly with real cash). You can equip a maximum of{' '}
          <strong className="text-white">2 power-ups</strong> in your pre-match loadout and use at most one per turn.
        </p>

        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="text-white font-bold">Hammer — Extra Line (No Extra Turn)</h4>
            <p className="text-slate-400">
              Places one extra legal edge on your turn. Anti-exploit rule: even if the Hammer line closes a home, it{' '}
              <strong className="text-amber-300">does NOT grant an extra turn</strong>.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="text-white font-bold">Shield — Lock a Premium Home</h4>
            <p className="text-slate-400">
              Targets any unclaimed premium home and protects it for <strong className="text-white">3 turns</strong> so your opponent cannot close
              its final wall during that window.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="text-white font-bold">Swap — Beneficial Trade</h4>
            <p className="text-slate-400">
              Trades one of your lower-value claimed homes for an opponent&apos;s higher-value claimed home. Only allowed when{' '}
              <code className="text-teal-300">ownValue &lt; opponentValue</code>.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="text-white font-bold">Bomb — Reopen a Chain</h4>
            <p className="text-slate-400">
              Removes any placed line whose adjacent homes are both still unclaimed, shattering traps and reopening chains. Disabled during{' '}
              <strong className="text-rose-300">Sudden Death</strong>.
            </p>
          </div>
        </div>

        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 text-xs space-y-1">
          <h4 className="font-bold text-white">5-Check Server Validation Pipeline</h4>
          <p className="text-slate-400">
            Every power-up intent is checked in order: (1) Your turn? → (2) Owned in inventory? → (3) Allowed in current phase? → (4) Valid target?
            → (5) Anti-stacking check (one power-up per turn; Hammer never stacks extra turns).
          </p>
        </div>
      </div>
    ),
  },
  {
    id: 'overtime',
    number: '05',
    title: 'Sudden Death, Timers & Grace',
    subtitle: 'How ties break and what happens if someone disconnects.',
    icon: Clock,
    accent: 'text-rose-300',
    content: (
      <div className="space-y-4 text-sm text-slate-300 leading-relaxed">
        <div className="bg-[#0B1220] border border-rose-500/30 rounded-xl p-4 space-y-2">
          <h4 className="font-bold text-rose-200 flex items-center gap-2">
            <Zap className="w-4 h-4 text-rose-400" /> Sudden Death Lightning Round
          </h4>
          <p className="text-xs text-slate-300">
            If both players finish the board tied on points, <strong className="text-white">no draw occurs</strong>. The server triggers{' '}
            <code className="text-rose-300">SUDDEN_DEATH_START</code>, resets the clock to <strong className="text-white">60 seconds</strong>, and
            spawns 3 single-line tiebreak homes. The <strong>first player to claim any tiebreak home wins immediately</strong>. If time expires,
            tiebreak resolves by total homes claimed.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-white">30-Second Turn Clock</h4>
            <p className="text-slate-400">
              In Live Online PvP, the turn clock runs strictly on the server. If a player hits 0s, the server auto-plays a legal edge so matches
              never stall.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-white">60-Second Disconnect Grace</h4>
            <p className="text-slate-400">
              If your network drops mid-match, your seat is preserved for 60 seconds. Reconnecting restores the exact authoritative board state.
              After 60s, the match forfeits cleanly.
            </p>
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'modes',
    number: '06',
    title: 'Modes, Ratings, Gauntlets & Clans',
    subtitle: 'Practice offline, compete live online, and climb Bronze → Master.',
    icon: Swords,
    accent: 'text-teal-300',
    content: (
      <div className="space-y-4 text-sm text-slate-300 leading-relaxed">
        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1">
            <h4 className="font-bold text-white">Practice vs AI</h4>
            <p className="text-slate-400">Rookie (~30%), Pro (~55%), and Master (~80%) AI tiers with instant heuristics on huge 9×9–20×20 boards.</p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1">
            <h4 className="font-bold text-white">Local Pass-and-Play</h4>
            <p className="text-slate-400">Play offline on one phone or browser tab with the exact same rule referee.</p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1">
            <h4 className="font-bold text-white">Live Online PvP</h4>
            <p className="text-slate-400">Real WebSocket rooms (<code className="text-teal-300">/ws</code>) with private 6-character room codes and matchmaking queue.</p>
          </div>
        </div>

        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 text-xs space-y-2">
          <h4 className="font-bold text-white">Glicko-2 Rating & Rank Ladder</h4>
          <p className="text-slate-400">
            New players begin at <strong className="text-white">1500 rating (RD 200)</strong>. Winning on a 3-win streak multiplies rating gains by{' '}
            <strong className="text-teal-300">1.5×</strong>; a 5-win streak multiplies by <strong className="text-teal-300">2.0×</strong>. Losses
            never drop displayed rank points thanks to the loss-aversion shield.
          </p>
          <div className="flex flex-wrap gap-3 font-mono text-[11px] pt-1">
            <span className="text-amber-500">Bronze &lt;1200</span>
            <span className="text-slate-300">Silver 1200–1499</span>
            <span className="text-amber-300">Gold 1500–1799</span>
            <span className="text-cyan-300">Diamond 1800–2099</span>
            <span className="text-teal-300 font-bold">Master 2100+</span>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          Complete <strong className="text-white">Daily (3 boards)</strong> and <strong className="text-white">Weekly (5 modifier boards)</strong>{' '}
          Gauntlets, fill your <strong className="text-white">Territory Map</strong> milestones (10 to 200 homes), and join a{' '}
          <strong className="text-white">Clan (Tetragon)</strong> to contribute weekly homes and share Line Coin pool rewards.
        </p>
      </div>
    ),
  },
  {
    id: 'wallet',
    number: '07',
    title: 'Accounts, ETB Deposits & Withdrawals',
    subtitle: 'How manual receipt verification, OCR, Telegram OTP, and dual approval work.',
    icon: Coins,
    accent: 'text-amber-300',
    content: (
      <div className="space-y-4 text-sm text-slate-300 leading-relaxed">
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-white">Deposit Flow (Step 1 → 4)</h4>
            <ol className="text-slate-400 list-decimal list-inside space-y-1">
              <li>Pick an enabled bank (telebirr, CBE, BOA, Dashen, Awash, M-PESA).</li>
              <li>Enter your amount and send to the assigned admin account with your unique <code className="text-amber-300">XF-XXXXXX</code> note.</li>
              <li>Upload your real JPG, PNG, or PDF receipt (max 5 MB).</li>
              <li>The server verifies magic bytes, checks SHA-256 duplicates, runs OCR, and queues it for admin statement verification.</li>
            </ol>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-white">Withdrawal Requirements</h4>
            <ul className="text-slate-400 list-disc list-inside space-y-1">
              <li>Link Telegram via <code className="text-teal-300">/start LL-XXXXXX</code> and verify a 6-digit OTP.</li>
              <li>Approved KYC with bank holder name matching your KYC name.</li>
              <li>Wagering requirement cleared & at least 1 round played since last deposit.</li>
              <li>Within your VIP daily limit (Bronze 15k → Platinum 500k ETB).</li>
            </ul>
          </div>
        </div>
        <p className="text-xs text-slate-400">
          Deposits above <strong className="text-white">20,000 ETB</strong> and withdrawals at or above{' '}
          <strong className="text-white">10,000 ETB</strong> require <strong className="text-amber-300">dual approval</strong> from two different
          administrators before funds move.
        </p>
      </div>
    ),
  },
  {
    id: 'security',
    number: '08',
    title: 'Fair Play, Anti-Cheat & Security',
    subtitle: 'How the server protects matches, receipts, and player funds.',
    icon: Shield,
    accent: 'text-emerald-300',
    content: (
      <div className="space-y-4 text-sm text-slate-300 leading-relaxed">
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-white flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-emerald-400" /> Server Authority & Signed Logs
            </h4>
            <p className="text-slate-400">
              Clients send move intents only—never outcomes. Every match result, deposit approval, withdrawal, and admin change is written to an
              append-only audit log signed with server HMAC-SHA256.
            </p>
          </div>
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-white flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-teal-400" /> Anti-Fraud Receipt Pipeline
            </h4>
            <p className="text-slate-400">
              Uploaded files are inspected by raw magic bytes (never trusting file extensions), rate-limited per hour/day, deduplicated by SHA-256
              and perceptual hash, and served only via 5-minute HMAC-signed expiring URLs.
            </p>
          </div>
        </div>
        <p className="text-xs text-slate-400">
          Passwords are salted and hashed with <code className="text-teal-300">scrypt</code>, sessions stay in memory (never{' '}
          <code className="text-slate-200">localStorage</code>), and RBAC enforces strict separation between Players, Sub-Admins, and the Super Admin.
        </p>
      </div>
    ),
  },
];

export const GuideView: React.FC<{ onStartPlaying?: () => void }> = ({ onStartPlaying }) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const chapter = CHAPTERS[activeIdx];
  const Icon = chapter.icon;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-5 mb-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white tracking-tight">
            How Tetragon Works
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Complete player handbook — rules, winning strategy, 3×3 to 20×20 boards, power-ups, online rooms, and payments.
          </p>
        </div>
        {onStartPlaying && (
          <button
            type="button"
            onClick={onStartPlaying}
            className="px-4 py-2 rounded-lg bg-[#2DD4BF] hover:bg-teal-300 text-[#0B1220] text-xs font-semibold transition cursor-pointer w-fit"
          >
            Jump Into a Match
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Chapter sidebar */}
        <aside className="lg:col-span-4 space-y-1.5">
          {CHAPTERS.map((ch, idx) => {
            const active = idx === activeIdx;
            const ChIcon = ch.icon;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`w-full text-left p-3.5 rounded-xl border transition flex items-start gap-3 cursor-pointer ${
                  active
                    ? 'bg-[#121B2E] border-[#2DD4BF]/60 text-white'
                    : 'bg-[#0F1829]/60 border-white/[0.06] text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <span className="font-mono text-xs text-slate-500 mt-0.5 shrink-0">{ch.number}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <ChIcon className={`w-3.5 h-3.5 shrink-0 ${active ? ch.accent : 'text-slate-500'}`} />
                    <span className="truncate">{ch.title}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">{ch.subtitle}</p>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Chapter body */}
        <article className="lg:col-span-8 bg-[#121B2E] border border-white/[0.08] rounded-2xl p-6 sm:p-8 flex flex-col gap-6">
          <header className="border-b border-white/[0.07] pb-4 flex items-start justify-between gap-4">
            <div>
              <span className="font-mono text-xs text-slate-400">Chapter {chapter.number} of 0{CHAPTERS.length}</span>
              <h2 className="font-display text-2xl font-bold text-white mt-1 flex items-center gap-2.5">
                <Icon className={`w-5 h-5 ${chapter.accent}`} />
                {chapter.title}
              </h2>
              <p className="text-xs text-slate-400 mt-1">{chapter.subtitle}</p>
            </div>
          </header>

          <div>{chapter.content}</div>

          <footer className="mt-auto pt-4 border-t border-white/[0.07] flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={activeIdx === 0}
              onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
              className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 disabled:opacity-35 hover:border-slate-500 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Previous
            </button>
            <span className="text-[11px] font-mono text-slate-500">
              {activeIdx + 1} / {CHAPTERS.length}
            </span>
            <button
              type="button"
              disabled={activeIdx === CHAPTERS.length - 1}
              onClick={() => setActiveIdx((i) => Math.min(CHAPTERS.length - 1, i + 1))}
              className="px-4 py-2 rounded-lg bg-[#2DD4BF] text-[#0B1220] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-35 hover:bg-teal-300 cursor-pointer"
            >
              Next Chapter <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </footer>
        </article>
      </div>
    </div>
  );
};
