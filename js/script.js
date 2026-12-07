// Game State
const gameState = {
  playerHand: [],
  botHand: [],
  drawDeck: [],
  discardPile: [],
  currentTurn: 'player',
  basePenalty: 0,
  stackMultiplier: 1,
  activeColor: null,
  playerCalledUno: false,
  botCalledUno: false,
  gameOver: false,
  activeDeckId: 1,     // 1 to 5
  lastWinner: null,     // null | 'player' | 'bot'
  dumpColor: null,
  pendingDumpIndex: null,
  botCatchCount: 0,
  playerUnoPenaltyCount: 0
};

const COLORS = ['red', 'blue', 'green', 'yellow'];
const MULTIPLIER_VALUES = ['x2', 'x4', 'x6'];
const MAX_VISIBLE_BOT_CARDS = 16;

const DECK_STYLES = {
  1: { name: 'Obsidian Classic', cssClass: 'deck-style-1', bgImage: '' },
  2: { name: 'Crimson Vanguard', cssClass: 'deck-style-2', bgImage: '' },
  3: { name: 'Electric Flux', cssClass: 'deck-style-3', bgImage: '' },
  4: { name: 'Emerald Sanctum', cssClass: 'deck-style-4', bgImage: '' },
  5: { name: 'Royal Eclipse', cssClass: 'deck-style-5', bgImage: '' }
};

// Optional helper so you can attach photo URLs or CSS classes anytime
function configureDeckStyle(deckId, { name, cssClass, bgImage } = {}) {
  if (!DECK_STYLES[deckId]) return;
  if (name) DECK_STYLES[deckId].name = name;
  if (cssClass) DECK_STYLES[deckId].cssClass = cssClass;
  if (typeof bgImage === 'string') DECK_STYLES[deckId].bgImage = bgImage;
}

// DOM Elements
const elements = {
  gameStatus: document.getElementById('game-status'),
  botHand: document.getElementById('bot-hand'),
  playerHand: document.getElementById('player-hand'),
  discardPile: document.getElementById('discard-pile'),
  botCount: document.getElementById('bot-card-count'),
  playerCount: document.getElementById('player-card-count'),
  stackIndicator: document.getElementById('stack-indicator'),
  stackCount: document.getElementById('stack-count'),
  activeColorBadge: document.getElementById('active-color-badge'),
  drawBtn: document.getElementById('draw-btn'),
  unoBtn: document.getElementById('uno-btn'),
  catchBotBtn: document.getElementById('catch-bot-btn'),
  drawDeck: document.getElementById('draw-deck'),
  winModal: document.getElementById('win-modal'),
  deckSelectModal: document.getElementById('deck-select-modal'),
  dumpColorModal: document.getElementById('dump-color-modal'),
  modalTitle: document.getElementById('modal-title'),
  modalDesc: document.getElementById('modal-desc'),
  restartBtn: document.getElementById('restart-btn')
};

// --- SOUND & VOICE ENGINE (Web Audio API + SpeechSynthesis) ---
const AudioContextClass = window.AudioContext || window.webkitAudioContext;
const audioCtx = AudioContextClass ? new AudioContextClass() : null;

function playSynthTone(freq, type = 'sine', duration = 0.15) {
  if (!audioCtx) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function playSound(type) {
  const fileAudio = document.getElementById(`${type}-sound`);
  if (fileAudio && fileAudio.src && fileAudio.currentTime !== undefined) {
    fileAudio.currentTime = 0;
    fileAudio.play().catch(() => playSynthFallback(type));
  } else {
    playSynthFallback(type);
  }
}

function playSynthFallback(type) {
  if (type === 'flip') playSynthTone(440, 'sine', 0.1);
  else if (type === 'stack') playSynthTone(880, 'square', 0.25);
  else if (type === 'draw') playSynthTone(330, 'triangle', 0.15);
  else if (type === 'uno') {
    playSynthTone(523, 'sawtooth', 0.15);
    setTimeout(() => playSynthTone(659, 'sawtooth', 0.25), 150);
  } else if (type === 'win') {
    [523, 659, 783, 1046].forEach((f, i) => setTimeout(() => playSynthTone(f, 'triangle', 0.3), i * 120));
  } else if (type === 'lose') {
    [400, 350, 300, 250].forEach((f, i) => setTimeout(() => playSynthTone(f, 'sawtooth', 0.3), i * 150));
  }
}

// Voice Speech Announcer
function speakText(text) {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.1;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
  }
}

function setStatus(message, voiceAnnouncement = null) {
  if (elements.gameStatus) {
    elements.gameStatus.textContent = message;
  }
  if (voiceAnnouncement) {
    speakText(voiceAnnouncement);
  }
}

// Penalty stack total (basePenalty holds the current stacked penalty directly)
function getPenaltyTotal() {
  return gameState.basePenalty > 0 ? gameState.basePenalty : 0;
}

function isMultiplierCard(card) {
  return MULTIPLIER_VALUES.includes(card.value);
}

function isTrumpCard(card) {
  return card.type === 'trump-dump';
}

function isSkipTurnCard(card) {
  return card.value === 'Skip' || card.value === 'Reverse';
}

function getMultiplierNumber(card) {
  if (card.value === 'x2') return 2;
  if (card.value === 'x4') return 4;
  if (card.value === 'x6') return 6;
  return 1;
}

function formatOrdinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

function getEscalationPrefix(count) {
  if (count === 2) return 'Double penalty! ';
  if (count === 3) return 'Triple penalty! ';
  if (count >= 4) return `${count}x penalty! `;
  return '';
}

function shuffleArray(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// Initialize 108-card Deck + optional 1-in-5 Trump Deck Dump card
function createDeck(deckId = gameState.activeDeckId, includeTrumpChance = true) {
  const deck = [];
  COLORS.forEach(color => {
    for (let i = 0; i <= 9; i++) {
      deck.push({ color, value: i.toString(), type: 'number', deckId });
      if (i !== 0) deck.push({ color, value: i.toString(), type: 'number', deckId });
    }
    deck.push({ color, value: '+2', type: 'draw', deckId });
    deck.push({ color, value: '+2', type: 'draw', deckId });
    deck.push({ color, value: 'Skip', type: 'action', deckId });
    deck.push({ color, value: 'Reverse', type: 'action', deckId });
  });

  for (let i = 0; i < 4; i++) {
    deck.push({ color: 'black', value: '+4', type: 'wild-draw', deckId });
    deck.push({ color: 'black', value: '+1', type: 'wild-shift', deckId });
  }

  MULTIPLIER_VALUES.forEach(mult => {
    for (let i = 0; i < 2; i++) {
      deck.push({ color: 'black', value: mult, type: 'multiplier', deckId });
    }
  });

  // 1 in 5 decks (20%) has the Trump DUMP card
  if (includeTrumpChance && Math.random() < 0.2) {
    deck.push({
      color: 'black',
      value: 'DUMP',
      type: 'trump-dump',
      deckId: 5
    });
  }

  return shuffleArray(deck);
}

// Resolve winner deck rule at start of round
function prepareRoundDeckId() {
  if (gameState.lastWinner === 'bot') {
    gameState.activeDeckId = Math.floor(Math.random() * 5) + 1;
    return true;
  }

  if (gameState.lastWinner === 'player' && elements.deckSelectModal) {
    elements.deckSelectModal.classList.remove('hidden');
    return false;
  }

  if (!gameState.lastWinner) {
    gameState.activeDeckId = 1;
  }
  return true;
}

// Call this from your deck selection buttons (1..5) when player wins
function selectDeckForNextRound(deckId) {
  if (!DECK_STYLES[deckId]) return;
  gameState.activeDeckId = deckId;
  if (elements.deckSelectModal) {
    elements.deckSelectModal.classList.add('hidden');
  }
  startRoundWithActiveDeck();
}

// Start Game
function initGame() {
  if (elements.winModal) elements.winModal.classList.add('hidden');
  const ready = prepareRoundDeckId();
  if (ready) {
    startRoundWithActiveDeck();
  }
}

function startRoundWithActiveDeck() {
  // Always refresh to 1 active deck at round start
  gameState.drawDeck = createDeck(gameState.activeDeckId, true);
  gameState.playerHand = gameState.drawDeck.splice(0, 7);
  gameState.botHand = gameState.drawDeck.splice(0, 7);

  let topCard = gameState.drawDeck.pop();
  while (!topCard || topCard.color === 'black' || topCard.type !== 'number') {
    if (topCard) gameState.drawDeck.unshift(topCard);
    if (gameState.drawDeck.length === 0) {
      gameState.drawDeck = createDeck(gameState.activeDeckId, true);
    }
    topCard = gameState.drawDeck.pop();
  }

  gameState.discardPile = [topCard];
  gameState.activeColor = topCard.color;
  gameState.basePenalty = 0;
  gameState.stackMultiplier = 1;
  gameState.playerCalledUno = false;
  gameState.botCalledUno = false;
  gameState.gameOver = false;
  gameState.currentTurn = 'player';
  gameState.dumpColor = null;
  gameState.pendingDumpIndex = null;
  gameState.botCatchCount = 0;
  gameState.playerUnoPenaltyCount = 0;

  if (elements.winModal) elements.winModal.classList.add('hidden');
  if (elements.deckSelectModal) elements.deckSelectModal.classList.add('hidden');
  if (elements.dumpColorModal) elements.dumpColorModal.classList.add('hidden');
  render();

  const deckName = DECK_STYLES[gameState.activeDeckId].name;
  setStatus(`Game Started (${deckName})! Your Turn.`);
}

// High-penalty (>80) dynamic deck expansion: 50% (54) to victim, 50% (54) to drawDeck
function applyMassivePenaltyWithNewDecks(targetHand, totalPenalty) {
  let remaining = totalPenalty;
  let addedDecks = 0;

  while (remaining > 0) {
    const newDeck = createDeck(gameState.activeDeckId, true);
    const penaltyChunk = newDeck.splice(0, 54);
    targetHand.push(...penaltyChunk);
    remaining -= penaltyChunk.length;

    // Remaining half of the 108-card deck goes into drawDeck
    gameState.drawDeck.push(...newDeck);
    addedDecks += 1;
  }

  return addedDecks;
}

function giveCardsToTarget(targetHand, countToDraw) {
  if (countToDraw <= 0) return { drawn: 0, decksAdded: 0 };

  if (countToDraw > 80) {
    const decksAdded = applyMassivePenaltyWithNewDecks(targetHand, countToDraw);
    return { drawn: countToDraw, decksAdded };
  }

  let drawn = 0;
  for (let i = 0; i < countToDraw; i++) {
    if (gameState.drawDeck.length === 0) replenishDeck();
    if (gameState.drawDeck.length > 0) {
      targetHand.push(gameState.drawDeck.pop());
      drawn += 1;
    }
  }
  return { drawn, decksAdded: 0 };
}

// UNO++ Stacking, Multiplier & Trump Logic
function canPlayCard(card) {
  const topCard = gameState.discardPile[gameState.discardPile.length - 1];

  if (isTrumpCard(card)) return true;
  if (isMultiplierCard(card)) return true;

  if (gameState.basePenalty > 0) {
    if (card.value === '+1' || card.value === '+4') return true;
    if (card.value === '+2' && card.color === gameState.activeColor) return true;
    return false;
  }

  if (card.color === 'black') return true;
  if (card.color === gameState.activeColor) return true;
  if (topCard && card.value === topCard.value) return true;

  return false;
}

function chooseDumpColor(ownerHand, isBot) {
  return getMostCommonColor(ownerHand) || (isBot ? 'red' : 'blue');
}

function applyCardEffect(card, ownerHand, opponentHand, isBot) {
  let isStackingMove = false;
  let dumpedCount = 0;
  let chosenDumpColor = null;

  // Card was already pushed onto discardPile right before applyCardEffect runs
  const previousCard = gameState.discardPile.length >= 2
    ? gameState.discardPile[gameState.discardPile.length - 2]
    : null;

  if (isTrumpCard(card)) {
    chosenDumpColor = gameState.dumpColor || chooseDumpColor(ownerHand, isBot);
    const dumpedColorCards = [];
    const keptCards = [];

    // Only dump cards strictly matching chosenDumpColor onto discardPile; keep wilds/multipliers/other colors
    ownerHand.forEach(c => {
      if (c.color === chosenDumpColor) {
        dumpedColorCards.push(c);
      } else {
        keptCards.push(c);
      }
    });

    ownerHand.length = 0;
    ownerHand.push(...keptCards);

    if (dumpedColorCards.length > 0) {
      gameState.discardPile.push(...dumpedColorCards);
    }

    gameState.activeColor = chosenDumpColor;
    gameState.dumpColor = null;
    gameState.basePenalty = 0;
    gameState.stackMultiplier = 1;
    dumpedCount = dumpedColorCards.length;
    isStackingMove = true;
  } else if (isMultiplierCard(card)) {
    const mult = getMultiplierNumber(card);
    gameState.stackMultiplier = mult;

    if (gameState.basePenalty > 0) {
      gameState.basePenalty = gameState.basePenalty * mult;
    } else {
      const numericBase = previousCard ? parseInt(previousCard.value, 10) : NaN;
      const baseValue = Number.isNaN(numericBase) ? 2 : numericBase;
      gameState.basePenalty = baseValue * mult;
    }

    if (previousCard && previousCard.color && previousCard.color !== 'black') {
      gameState.activeColor = previousCard.color;
    } else if (card.color && card.color !== 'black') {
      gameState.activeColor = card.color;
    } else {
      const fallback = isBot ? 'red' : 'blue';
      gameState.activeColor = getMostCommonColor(ownerHand) || fallback;
    }

    isStackingMove = true;
  } else {
    if (card.value === '+4') {
      gameState.basePenalty += 4;
      isStackingMove = true;
    } else if (card.value === '+2') {
      // Stack/multiply when a penalty is already active; otherwise start at +2
      if (gameState.basePenalty > 0) {
        gameState.basePenalty = gameState.basePenalty * 2;
      } else {
        gameState.basePenalty += 2;
      }
      isStackingMove = true;
    } else if (card.value === '+1') {
      gameState.basePenalty += 1;
      isStackingMove = true;
    }

    if (card.color === 'black') {
      const fallback = isBot ? 'red' : 'blue';
      gameState.activeColor = getMostCommonColor(ownerHand) || fallback;
    } else {
      gameState.activeColor = card.color;
    }
  }

  return { isStackingMove, dumpedCount, chosenDumpColor };
}

function finalizePlayerMove(card, dumpedCount, chosenDumpColor) {
  if (gameState.playerHand.length === 0) {
    triggerGameOver(true);
    return;
  }

  // Escalating UNO penalty if player dropped to 1 card without calling UNO
  if (gameState.playerHand.length === 1 && !gameState.playerCalledUno) {
    gameState.playerUnoPenaltyCount += 1;
    const strike = gameState.playerUnoPenaltyCount;
    const penaltyCards = 7 * strike;
    const prefix = getEscalationPrefix(strike);
    const ordinal = formatOrdinal(strike);

    const { drawn, decksAdded } = giveCardsToTarget(gameState.playerHand, penaltyCards);
    playSound('draw');
    gameState.playerCalledUno = false;
    gameState.currentTurn = 'bot';
    render();

    const deckNote = decksAdded > 0 ? ` (${decksAdded} new deck${decksAdded > 1 ? 's' : ''} split 50/50!)` : '';
    setStatus(
      `Forgot UNO (${ordinal} time)! ${prefix}You draw +${drawn} penalty cards!${deckNote}`,
      `Forgot UNO ${ordinal} time! Drew ${drawn} penalty cards!`
    );
    setTimeout(botTurn, 1200);
    return;
  }

  if (gameState.playerHand.length > 1) {
    gameState.playerCalledUno = false;
  }

  const isDump = isTrumpCard(card);
  const skipsOpponent = !isDump && getPenaltyTotal() === 0 && isSkipTurnCard(card);
  const total = getPenaltyTotal();

  if (isDump) {
    setStatus(
      `DUMP (${chosenDumpColor.toUpperCase()})! Dumped ${dumpedCount} ${chosenDumpColor} card(s). Active color: ${chosenDumpColor}.`,
      `Dumped ${dumpedCount} ${chosenDumpColor} cards`
    );
  } else if (total > 0) {
    setStatus(`Played ${card.value}! Stack is now +${total} (${gameState.activeColor}).`, `Penalty stack ${total}`);
  } else if (skipsOpponent) {
    setStatus(`Played ${card.value}! Bot skipped — Your Turn again!`);
  } else {
    setStatus(`Played ${card.color} ${card.value}. Bot's turn...`);
  }

  gameState.currentTurn = skipsOpponent ? 'player' : 'bot';
  render();
  if (!skipsOpponent) {
    setTimeout(botTurn, 1200);
  }
}

// Called when player picks a color in #dump-color-modal
function confirmPlayerDumpColor(color) {
  if (!COLORS.includes(color) || gameState.pendingDumpIndex === null) return;
  const index = gameState.pendingDumpIndex;
  gameState.pendingDumpIndex = null;
  gameState.dumpColor = color;

  if (elements.dumpColorModal) {
    elements.dumpColorModal.classList.add('hidden');
  }

  const card = gameState.playerHand.splice(index, 1)[0];
  gameState.discardPile.push(card);

  const { isStackingMove, dumpedCount, chosenDumpColor } = applyCardEffect(
    card,
    gameState.playerHand,
    gameState.botHand,
    false
  );
  playSound(isStackingMove ? 'stack' : 'flip');
  finalizePlayerMove(card, dumpedCount, chosenDumpColor);
}

// Player Play
function playCard(index) {
  if (gameState.currentTurn !== 'player' || gameState.gameOver) return;
  if (gameState.pendingDumpIndex !== null) return;

  const card = gameState.playerHand[index];
  if (!card || !canPlayCard(card)) {
    if (gameState.basePenalty > 0) {
      setStatus(
        `Stack active (+${getPenaltyTotal()})! Play ${gameState.activeColor} +2, +4, +1, multiplier, Trump, or Draw.`
      );
    } else {
      setStatus(`Cannot play ${card ? card.value : 'card'}. Match color ${gameState.activeColor} or value.`);
    }
    return;
  }

  // If player plays DUMP and modal exists, let player pick color first
  if (isTrumpCard(card) && elements.dumpColorModal) {
    gameState.pendingDumpIndex = index;
    elements.dumpColorModal.classList.remove('hidden');
    setStatus('Pick a color to DUMP from your hand!');
    return;
  }

  gameState.playerHand.splice(index, 1);
  gameState.discardPile.push(card);

  const { isStackingMove, dumpedCount, chosenDumpColor } = applyCardEffect(
    card,
    gameState.playerHand,
    gameState.botHand,
    false
  );
  playSound(isStackingMove ? 'stack' : 'flip');
  finalizePlayerMove(card, dumpedCount, chosenDumpColor);
}

// Player Draw
function drawCard() {
  if (gameState.currentTurn !== 'player' || gameState.gameOver) return;

  const countToDraw = gameState.basePenalty > 0 ? getPenaltyTotal() : 1;
  const { drawn, decksAdded } = giveCardsToTarget(gameState.playerHand, countToDraw);
  if (gameState.playerHand.length > 1) {
    gameState.playerCalledUno = false;
  }

  playSound('draw');
  if (gameState.basePenalty > 0) {
    const deckNote = decksAdded > 0 ? ` (${decksAdded} new deck${decksAdded > 1 ? 's' : ''} added!)` : '';
    setStatus(`Drew ${drawn} penalty cards!${deckNote}`, `Drew ${drawn} cards`);
    gameState.basePenalty = 0;
    gameState.stackMultiplier = 1;
  } else {
    setStatus(`Drew ${drawn} card.`);
  }

  gameState.currentTurn = 'bot';
  render();
  setTimeout(botTurn, 1200);
}

// Bot Turn
function botTurn() {
  if (gameState.currentTurn !== 'bot' || gameState.gameOver) return;

  if (gameState.botHand.length === 2) {
    gameState.botCalledUno = Math.random() > 0.5;
    if (gameState.botCalledUno) speakText('Bot says UNO!');
  }

  const validIndices = [];
  gameState.botHand.forEach((card, idx) => {
    if (canPlayCard(card)) validIndices.push(idx);
  });

  if (validIndices.length > 0) {
    const cardIndex = validIndices[0];
    const card = gameState.botHand.splice(cardIndex, 1)[0];
    gameState.discardPile.push(card);

    if (gameState.botHand.length > 1) {
      gameState.botCalledUno = false;
    }

    const { isStackingMove, dumpedCount, chosenDumpColor } = applyCardEffect(
      card,
      gameState.botHand,
      gameState.playerHand,
      true
    );
    playSound(isStackingMove ? 'stack' : 'flip');

    if (gameState.botHand.length === 0) {
      triggerGameOver(false);
      return;
    }

    const isDump = isTrumpCard(card);
    const skipsOpponent = !isDump && getPenaltyTotal() === 0 && isSkipTurnCard(card);
    const total = getPenaltyTotal();

    if (isDump) {
      setStatus(
        `Bot played DUMP (${chosenDumpColor.toUpperCase()})! Dumped ${dumpedCount} ${chosenDumpColor} card(s). Your Turn!`,
        `Bot dumped ${chosenDumpColor} cards`
      );
    } else if (total > 0) {
      setStatus(`Bot played ${card.value}! Stack is now +${total} (${gameState.activeColor}).`, `Bot stacked ${card.value}`);
    } else if (skipsOpponent) {
      setStatus(`Bot played ${card.value}! You're skipped — Bot goes again!`);
    } else {
      setStatus(`Bot played ${card.value}. Your Turn!`);
    }

    gameState.currentTurn = skipsOpponent ? 'bot' : 'player';
    render();
    if (skipsOpponent) {
      setTimeout(botTurn, 1200);
    }
  } else {
    const countToDraw = gameState.basePenalty > 0 ? getPenaltyTotal() : 1;
    const { drawn, decksAdded } = giveCardsToTarget(gameState.botHand, countToDraw);
    if (gameState.botHand.length > 1) {
      gameState.botCalledUno = false;
    }
    playSound('draw');

    if (gameState.basePenalty > 0) {
      const deckNote = decksAdded > 0 ? ` (${decksAdded} new deck${decksAdded > 1 ? 's' : ''} split 50/50!)` : '';
      setStatus(`Bot took +${drawn} penalty cards! Your Turn!${deckNote}`, `Bot drew ${drawn}`);
      gameState.basePenalty = 0;
      gameState.stackMultiplier = 1;
    } else {
      setStatus(`Bot drew ${drawn} card. Your Turn!`);
    }

    gameState.currentTurn = 'player';
    render();
  }
}

function triggerGameOver(playerWon) {
  gameState.gameOver = true;
  gameState.lastWinner = playerWon ? 'player' : 'bot';
  render();

  if (playerWon) {
    playSound('win');
    setStatus('🎉 You WON UNO++!', 'Congratulations! You won!');
    if (elements.modalTitle) elements.modalTitle.textContent = '🏆 Victory!';
    if (elements.modalDesc) {
      elements.modalDesc.textContent = 'You cleared your hand! Pick your deck style for the next round.';
    }
  } else {
    const nextBotDeck = Math.floor(Math.random() * 5) + 1;
    gameState.activeDeckId = nextBotDeck;
    playSound('lose');
    setStatus(`🤖 Computer Bot Won! Next deck: ${DECK_STYLES[nextBotDeck].name}.`, 'Computer bot won the game.');
    if (elements.modalTitle) elements.modalTitle.textContent = '🤖 Game Over';
    if (elements.modalDesc) {
      elements.modalDesc.textContent = `Bot won and picked ${DECK_STYLES[nextBotDeck].name} (Deck ${nextBotDeck}) for the next round!`;
    }
  }

  setTimeout(() => {
    if (elements.winModal) elements.winModal.classList.remove('hidden');
  }, 600);
}

function getMostCommonColor(hand) {
  const counts = { red: 0, blue: 0, green: 0, yellow: 0 };
  hand.forEach(c => { if (counts[c.color] !== undefined) counts[c.color]++; });
  return Object.keys(counts).reduce((a, b) => counts[a] > counts[b] ? a : b);
}

function replenishDeck() {
  if (gameState.discardPile.length <= 1) return;
  const top = gameState.discardPile.pop();
  gameState.drawDeck = shuffleArray(gameState.discardPile.splice(0));
  gameState.discardPile = [top];
}

function applyDeckVisualToBack(cardEl, deckId = gameState.activeDeckId) {
  const targetEl = cardEl && cardEl.classList.contains('back-card')
    ? cardEl
    : cardEl && cardEl.querySelector('.back-card');
  if (!targetEl) return;

  const style = DECK_STYLES[deckId] || DECK_STYLES[1];
  targetEl.className = `card back-card ${style.cssClass}`;
  if (style.bgImage) {
    targetEl.style.backgroundImage = style.bgImage.startsWith('url(')
      ? style.bgImage
      : `url("${style.bgImage}")`;
    targetEl.style.backgroundSize = 'cover';
    targetEl.style.backgroundPosition = 'center';
  } else {
    targetEl.style.backgroundImage = '';
  }
}

function render() {
  if (elements.playerCount) elements.playerCount.textContent = gameState.playerHand.length;
  if (elements.botCount) elements.botCount.textContent = gameState.botHand.length;

  if (elements.drawDeck) {
    applyDeckVisualToBack(elements.drawDeck, gameState.activeDeckId);
  }

  if (elements.botHand) {
    elements.botHand.innerHTML = '';
    const visibleBotCards = Math.min(gameState.botHand.length, MAX_VISIBLE_BOT_CARDS);
    for (let i = 0; i < visibleBotCards; i++) {
      const card = gameState.botHand[i];
      const cardEl = document.createElement('div');
      cardEl.className = 'card back-card';
      applyDeckVisualToBack(cardEl, card.deckId || gameState.activeDeckId);
      cardEl.innerHTML = '<span>UNO</span>';
      elements.botHand.appendChild(cardEl);
    }
    if (gameState.botHand.length > MAX_VISIBLE_BOT_CARDS) {
      const overflowEl = document.createElement('div');
      overflowEl.className = 'card back-card overflow-badge';
      overflowEl.innerHTML = `<span>+${gameState.botHand.length - MAX_VISIBLE_BOT_CARDS}</span>`;
      elements.botHand.appendChild(overflowEl);
    }
  }

  if (elements.playerHand) {
    elements.playerHand.innerHTML = '';
    gameState.playerHand.forEach((card, index) => {
      const cardEl = document.createElement('div');
      cardEl.className = `card ${card.color}`;
      cardEl.innerHTML = `<span>${card.value}</span>`;
      cardEl.addEventListener('click', () => playCard(index));
      elements.playerHand.appendChild(cardEl);
    });
  }

  if (elements.discardPile) {
    elements.discardPile.innerHTML = '';
    if (gameState.discardPile.length > 0) {
      const topCard = gameState.discardPile[gameState.discardPile.length - 1];
      const topEl = document.createElement('div');
      topEl.className = `card ${topCard.color === 'black' ? (gameState.activeColor || 'black') : topCard.color}`;
      topEl.innerHTML = `<span>${topCard.value}</span>`;
      elements.discardPile.appendChild(topEl);
    }
  }

  const total = getPenaltyTotal();
  if (elements.stackIndicator && elements.stackCount) {
    if (total > 0) {
      elements.stackIndicator.classList.remove('hidden');
      elements.stackCount.textContent = total;
    } else {
      elements.stackIndicator.classList.add('hidden');
    }
  }

  if (elements.activeColorBadge) {
    elements.activeColorBadge.style.backgroundColor = gameState.activeColor || '#ffffff';
  }
}

// Listeners
if (elements.drawBtn) elements.drawBtn.addEventListener('click', drawCard);
if (elements.drawDeck) elements.drawDeck.addEventListener('click', drawCard);
if (elements.unoBtn) {
  elements.unoBtn.addEventListener('click', () => {
    gameState.playerCalledUno = true;
    playSound('uno');
    setStatus('You called UNO!', 'UNO!');
  });
}

if (elements.catchBotBtn) {
  elements.catchBotBtn.addEventListener('click', () => {
    if (gameState.botHand.length === 1 && !gameState.botCalledUno) {
      gameState.botCatchCount += 1;
      const strike = gameState.botCatchCount;
      const penaltyCards = 7 * strike;
      const prefix = getEscalationPrefix(strike);
      const ordinal = formatOrdinal(strike);

      const { drawn, decksAdded } = giveCardsToTarget(gameState.botHand, penaltyCards);
      playSound('stack');
      const deckNote = decksAdded > 0 ? ` (${decksAdded} new deck${decksAdded > 1 ? 's' : ''} split 50/50!)` : '';
      setStatus(
        `Bot caught ${ordinal} time! ${prefix}Bot draws +${drawn} cards!${deckNote}`,
        `Bot caught ${ordinal} time! ${drawn} penalty cards!`
      );
      render();
    } else {
      setStatus('Bot is safe!');
    }
  });
}

if (elements.restartBtn) elements.restartBtn.addEventListener('click', initGame);

// Start
initGame();
