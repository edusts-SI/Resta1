
import React, { useState, useEffect, useCallback } from 'react';
import { SectionWrapper } from './SectionWrapper';
import { BoardLayout, CellState, Position, GameRecord } from '../types';
import { INITIAL_BOARD, TOTAL_PEGS_START } from '../constants';
import { saveScoreToFirebase, getTopScoresFromFirebase } from '../firebase';

type GameStatus = 'playing' | 'won' | 'lost';

const formatTime = (seconds: number): string => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

const GameBoard: React.FC = () => {
  // Game State
  const [board, setBoard] = useState<BoardLayout>(INITIAL_BOARD);
  const [selectedPeg, setSelectedPeg] = useState<Position | null>(null);
  const [pegCount, setPegCount] = useState<number>(TOTAL_PEGS_START);
  const [gameStatus, setGameStatus] = useState<GameStatus>('playing');
  
  // Timer & Records State
  const [timeElapsed, setTimeElapsed] = useState<number>(0);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(true);
  const [playerName, setPlayerName] = useState<string>('');
  const [records, setRecords] = useState<GameRecord[]>([]);
  const [showSaveForm, setShowSaveForm] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isLoadingRecords, setIsLoadingRecords] = useState<boolean>(false);

  // Helper function to fetch records
  const fetchGlobalRecords = useCallback(async () => {
    setIsLoadingRecords(true);
    try {
      // Busca do Firebase
      const firebaseRecords = await getTopScoresFromFirebase();
      
      if (firebaseRecords && firebaseRecords.length > 0) {
        // @ts-ignore
        setRecords(firebaseRecords);
        // Atualiza cache local para acesso offline futuro
        localStorage.setItem('restaUmRecords', JSON.stringify(firebaseRecords));
      } else {
        // Se Firebase retornar vazio (ou for a primeira vez), tenta local
        const savedRecords = localStorage.getItem('restaUmRecords');
        if (savedRecords) {
          setRecords(JSON.parse(savedRecords));
        }
      }
    } catch (error) {
      console.error("Erro na sincronização:", error);
      // Fallback silencioso para local
      const savedRecords = localStorage.getItem('restaUmRecords');
      if (savedRecords) {
        setRecords(JSON.parse(savedRecords));
      }
    } finally {
      setIsLoadingRecords(false);
    }
  }, []);

  // Load records on mount
  useEffect(() => {
    // 1. Carrega local imediatamente para UX rápida
    const savedRecords = localStorage.getItem('restaUmRecords');
    if (savedRecords) {
      setRecords(JSON.parse(savedRecords));
    }
    // 2. Tenta buscar do servidor
    fetchGlobalRecords();
  }, [fetchGlobalRecords]);

  // Timer Logic
  useEffect(() => {
    let interval: number;
    if (isTimerRunning && gameStatus === 'playing') {
      interval = window.setInterval(() => {
        setTimeElapsed((prev) => prev + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isTimerRunning, gameStatus]);

  // Movement Logic
  const isValidMove = useCallback((from: Position, to: Position, currentBoard: BoardLayout): boolean => {
    if (to.row < 0 || to.row >= currentBoard.length || to.col < 0 || to.col >= currentBoard[0].length) {
      return false; 
    }
    if (currentBoard[to.row][to.col] !== CellState.Empty) {
      return false; 
    }
    const dRow = to.row - from.row;
    const dCol = to.col - from.col;
    if (!((Math.abs(dRow) === 2 && dCol === 0) || (dRow === 0 && Math.abs(dCol) === 2))) {
      return false;
    }
    const jumpedPegRow = from.row + dRow / 2;
    const jumpedPegCol = from.col + dCol / 2;
    return currentBoard[jumpedPegRow][jumpedPegCol] === CellState.Peg;
  }, []);
  
  const hasAnyValidMove = useCallback((currentBoard: BoardLayout): boolean => {
    for (let r = 0; r < currentBoard.length; r++) {
      for (let c = 0; c < currentBoard[r].length; c++) {
        if (currentBoard[r][c] === CellState.Peg) {
          const destinations: Position[] = [
            { row: r - 2, col: c },
            { row: r + 2, col: c },
            { row: r, col: c - 2 },
            { row: r, col: c + 2 },
          ];
          for (const dest of destinations) {
            if (isValidMove({ row: r, col: c }, dest, currentBoard)) {
              return true; 
            }
          }
        }
      }
    }
    return false; 
  }, [isValidMove]);

  // Game Status Check
  useEffect(() => {
    if (pegCount <= 1) {
      setGameStatus('won');
      setIsTimerRunning(false);
      setShowSaveForm(true);
    } else if (!hasAnyValidMove(board)) {
      setGameStatus('lost');
      setIsTimerRunning(false);
    }
  }, [pegCount, board, hasAnyValidMove]);

  const handleCellClick = (row: number, col: number) => {
    if (gameStatus !== 'playing') return;
    const cellState = board[row][col];
    
    if (selectedPeg) {
      if (isValidMove(selectedPeg, { row, col }, board)) {
        const newBoard = board.map(r => [...r]);
        newBoard[selectedPeg.row][selectedPeg.col] = CellState.Empty;
        newBoard[row][col] = CellState.Peg;
        const jumpedPegRow = selectedPeg.row + (row - selectedPeg.row) / 2;
        const jumpedPegCol = selectedPeg.col + (col - selectedPeg.col) / 2;
        newBoard[jumpedPegRow][jumpedPegCol] = CellState.Empty;
        
        setBoard(newBoard);
        setPegCount(prev => prev - 1);
        setSelectedPeg(null);
      } else {
        setSelectedPeg(cellState === CellState.Peg ? { row, col } : null);
      }
    } else {
      if (cellState === CellState.Peg) {
        setSelectedPeg({ row, col });
      }
    }
  };

  const resetGame = () => {
    setBoard(INITIAL_BOARD);
    setPegCount(TOTAL_PEGS_START);
    setSelectedPeg(null);
    setGameStatus('playing');
    setTimeElapsed(0);
    setIsTimerRunning(true);
    setShowSaveForm(false);
    setPlayerName('');
  };

  const saveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerName.trim()) return;
    if (isSaving) return;

    setIsSaving(true);
    
    // UI Otimista: Adiciona na tela antes de confirmar no banco
    const tempRecord: GameRecord = {
      id: Date.now().toString(), // ID temporário
      name: playerName.trim(),
      timeInSeconds: timeElapsed,
      date: new Date().toLocaleDateString('pt-BR')
    };

    const newRecordsList = [...records, tempRecord].sort((a, b) => a.timeInSeconds - b.timeInSeconds);
    setRecords(newRecordsList);
    // Salva backup local
    localStorage.setItem('restaUmRecords', JSON.stringify(newRecordsList));
    
    // Esconde o form
    setShowSaveForm(false);

    try {
      // Salva no banco Global
      await saveScoreToFirebase(playerName.trim(), timeElapsed);
      
      // Atualiza a lista oficial do banco para garantir que temos os IDs corretos e dados de outros jogadores
      await fetchGlobalRecords();
    } catch (error) {
      console.error("Erro ao salvar no Firebase, mas salvo localmente:", error);
    } finally {
      setIsSaving(false);
    }
  };

  const getGameStatusMessage = () => {
    if (gameStatus === 'won') {
      return 'Vitória! Você completou o desafio.';
    }
    if (gameStatus === 'lost') {
      return 'Fim de Jogo! Não há mais movimentos.';
    }
    return 'Clique na peça para selecionar e no espaço vazio para saltar.';
  };

  return (
    <SectionWrapper title="Hora do Desafio!">
      <div className="flex flex-col items-center gap-6">
        
        {/* Header */}
        <div className="flex flex-row justify-between items-center w-full max-w-md bg-gray-800 p-4 rounded-xl border border-gray-700 shadow-lg">
          <div className="flex flex-col">
            <span className="text-gray-400 text-xs uppercase tracking-wider font-bold">Peças</span>
            <span className="text-2xl font-mono font-bold text-teal-400">{pegCount}</span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-gray-400 text-xs uppercase tracking-wider font-bold">Tempo</span>
            <span className={`text-2xl font-mono font-bold ${isTimerRunning ? 'text-white' : gameStatus === 'won' ? 'text-green-400' : 'text-red-400'}`}>
              {formatTime(timeElapsed)}
            </span>
          </div>
        </div>

        {/* Status Message */}
        <div className="w-full max-w-md text-center">
          <p className={`text-lg font-semibold ${gameStatus === 'won' ? 'text-green-400' : gameStatus === 'lost' ? 'text-amber-400' : 'text-gray-300'}`}>
            {getGameStatusMessage()}
          </p>
        </div>

        {/* Victory Form */}
        {showSaveForm && (
          <form onSubmit={saveRecord} className="w-full max-w-md bg-gradient-to-br from-teal-900 to-gray-800 p-6 rounded-xl border border-teal-500/50 shadow-2xl animate-fade-in relative z-20">
            {isSaving && (
              <div className="absolute inset-0 bg-gray-900/50 flex items-center justify-center rounded-xl z-30">
                <div className="flex flex-col items-center">
                   <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-500 mb-2"></div>
                   <span className="text-xs text-white">Salvando...</span>
                </div>
              </div>
            )}
            <h3 className="text-xl font-bold text-white mb-2">Novo Recorde! 🏆</h3>
            <p className="text-gray-300 mb-4">Você terminou em <span className="font-bold text-white">{formatTime(timeElapsed)}</span>.</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Digite seu nome"
                className="flex-1 bg-gray-900 border border-gray-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                maxLength={20}
                autoFocus
                required
                disabled={isSaving}
              />
              <button
                type="submit"
                disabled={isSaving}
                className="bg-teal-500 hover:bg-teal-600 text-white font-bold py-2 px-4 rounded-lg transition-colors disabled:opacity-50"
              >
                Salvar
              </button>
            </div>
          </form>
        )}

        {/* Game Board */}
        <div className="bg-gray-800 p-2 sm:p-4 rounded-xl shadow-2xl border border-gray-700 relative">
           {gameStatus !== 'playing' && !showSaveForm && (
             <div className="absolute inset-0 z-10 bg-gray-900/20 rounded-xl pointer-events-none"></div>
           )}
           
          {board.map((row, rIdx) => (
            <div key={rIdx} className="flex">
              {row.map((cell, cIdx) => (
                <div 
                  key={`${rIdx}-${cIdx}`}
                  className="w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 flex items-center justify-center"
                  onClick={() => cell !== CellState.Invalid && handleCellClick(rIdx, cIdx)}
                >
                  {cell !== CellState.Invalid && (
                    <div className={`w-full h-full rounded-full flex items-center justify-center transition-colors duration-200 ${cell !== CellState.Empty ? 'cursor-pointer' : 'cursor-default'}`}>
                      {cell === CellState.Peg && (
                        <div className={`w-8 h-8 sm:w-10 sm:h-10 md:w-12 md:h-12 rounded-full bg-teal-400 shadow-md transition-all duration-200 ${selectedPeg?.row === rIdx && selectedPeg?.col === cIdx ? 'ring-4 ring-offset-2 ring-offset-gray-800 ring-blue-500 scale-110' : 'hover:bg-teal-300'}`}></div>
                      )}
                      {cell === CellState.Empty && (
                        <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-gray-700 hover:bg-gray-600"></div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>

        {/* Controls */}
        <button
          onClick={resetGame}
          className="w-full max-w-md px-8 py-3 bg-blue-600 text-white font-bold rounded-lg shadow-lg hover:bg-blue-700 transition-colors duration-300 ease-in-out transform hover:scale-105"
        >
          {gameStatus === 'playing' ? 'Reiniciar Jogo' : 'Jogar Novamente'}
        </button>

        {/* Hall of Fame */}
        <div className="w-full max-w-md mt-8">
            <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2 justify-between">
              <span className="flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M10 2a1 1 0 011 1v1.323l3.954 1.582 1.699-3.181a1 1 0 011.827 1.035l-1.155 2.156A8.99 8.99 0 0118 8v8a1 1 0 11-2 0V9.414l-2.121 2.122a1 1 0 000 1.414 1 1 0 001.414 0l2.829-2.829a1 1 0 00-1.415-1.414L15.32 10.12A6.974 6.974 0 0014 6.315V16a3 3 0 11-6 0V6.315a6.974 6.974 0 00-1.32 3.805l1.393-1.393a1 1 0 10-1.414 1.414l2.828 2.829a1 1 0 001.414 0 1 1 0 000-1.414l-2.121-2.122V16a1 1 0 11-2 0V8c0-1.636.425-3.166 1.16-4.506l-1.155-2.156a1 1 0 011.827-1.035L8 5.323V3a1 1 0 011-1z" clipRule="evenodd" />
                </svg>
                Ranking Global
              </span>
              <div className="flex items-center gap-2">
                <button 
                  onClick={fetchGlobalRecords} 
                  disabled={isLoadingRecords}
                  className="p-1 rounded hover:bg-gray-700 transition-colors"
                  title="Atualizar Ranking"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className={`h-5 w-5 text-teal-400 ${isLoadingRecords ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                </button>
              </div>
            </h3>
            
            {records.length > 0 ? (
              <div className="bg-gray-800 rounded-xl overflow-hidden border border-gray-700">
                <table className="w-full text-left text-sm text-gray-400">
                  <thead className="bg-gray-700 text-gray-200 uppercase font-bold text-xs">
                    <tr>
                      <th className="px-4 py-3">#</th>
                      <th className="px-4 py-3">Nome</th>
                      <th className="px-4 py-3 text-right">Tempo</th>
                      <th className="px-4 py-3 text-right">Data</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-700">
                    {records.map((record, index) => (
                      <tr key={record.id} className={`transition-colors ${record.name === playerName ? 'bg-teal-900/30' : 'hover:bg-gray-750'}`}>
                        <td className="px-4 py-3 font-mono text-teal-500 font-bold">{index + 1}</td>
                        <td className={`px-4 py-3 font-medium ${record.name === playerName ? 'text-teal-300' : 'text-white'}`}>{record.name}</td>
                        <td className="px-4 py-3 text-right font-mono text-gray-300">{formatTime(record.timeInSeconds)}</td>
                        <td className="px-4 py-3 text-right text-xs">{record.date}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
               <div className="bg-gray-800/50 rounded-xl p-8 border border-gray-700 border-dashed text-center">
                 <p className="text-gray-500">
                   {isLoadingRecords ? 'Carregando ranking...' : 'Ainda não há recordes. Seja o primeiro a vencer!'}
                 </p>
               </div>
            )}
        </div>
      </div>
    </SectionWrapper>
  );
};

export const GameSection = GameBoard;
