import React, { useState, useRef, useEffect } from 'react';
import { 
  PaperAirplaneIcon, 
  MicrophoneIcon, 
  PaperClipIcon, 
  XMarkIcon,
  SpeakerWaveIcon,
  StopIcon,
  Cog6ToothIcon,
  ArrowPathIcon,
  DocumentTextIcon
} from '@heroicons/react/24/outline';
import ReactMarkdown from 'react-markdown';
import { Message, UploadedFile, TTSSettings } from '../types';
import { sendMessageToDify, uploadFileToDify } from '../services/difyService';

interface ChatInterfaceProps {
  mode: 'research' | 'scribe';
  apiKey: string;
  onExit: () => void;
}

const ChatInterface: React.FC<ChatInterfaceProps> = ({ mode, apiKey, onExit }) => {
  // -- State --
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: mode === 'research' 
        ? "Hello. I am **CLARA Research**. Ask me about medical protocols, drug interactions, or latest clinical guidelines."
        : "System Online. I am **CLARA Scribe**. Upload patient consultation audio or start speaking to generate FHIR records.",
      timestamp: Date.now(),
      suggestedQuestions: mode === 'research' 
        ? ["Latest protocols for Type 2 Diabetes?", "Contraindications for Aspirin?", "Summary of new cardiology guidelines"]
        : ["Start new patient record", "Summarize last consultation"]
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  
  // TTS Settings
  const [ttsConfig, setTtsConfig] = useState<TTSSettings>({
    enabled: true,
    autoPlay: false,
    lang: 'en-US',
    voiceURI: null,
    rate: 1,
    pitch: 1
  });
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Refs
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null); // Type as any for browser capability check
  
  // -- Effects --

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Load voices
  useEffect(() => {
    const loadVoices = () => {
      const availableVoices = window.speechSynthesis.getVoices();
      setVoices(availableVoices);
      if (!ttsConfig.voiceURI && availableVoices.length > 0) {
        // Prefer a female voice for "Clara" if available
        const preferred = availableVoices.find(v => v.name.includes('Samantha') || v.name.includes('Google US English')) || availableVoices[0];
        setTtsConfig(prev => ({ ...prev, voiceURI: preferred.voiceURI }));
      }
    };
    
    window.speechSynthesis.onvoiceschanged = loadVoices;
    loadVoices();

    return () => {
      window.speechSynthesis.cancel();
    }
  }, []);

  // Auto-play effect
  useEffect(() => {
    if (ttsConfig.autoPlay && messages.length > 0) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg.role === 'assistant' && lastMsg.id !== 'welcome') {
        speak(lastMsg.content);
      }
    }
  }, [messages, ttsConfig.autoPlay]);

  // -- Handlers --

  const handleSendMessage = async (text: string = inputValue) => {
    if ((!text.trim() && files.length === 0) || isLoading) return;

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: text,
      timestamp: Date.now(),
      files: [...files]
    };

    setMessages(prev => [...prev, userMsg]);
    setInputValue('');
    setFiles([]);
    setIsLoading(true);

    try {
      // Prepare files for Dify
      const difyFiles = userMsg.files?.map(f => ({
        type: 'image', // Simplified: Dify mostly accepts images in chat unless configured for knowledge base
        transfer_method: 'remote_url', // or local_file if we had the upload ID. 
        // Since we don't have a backend to host, we assume Dify upload returns an ID we use.
        upload_file_id: f.id,
        url: f.url 
      })) || [];

      // Send to Dify
      const response = await sendMessageToDify(apiKey, text, conversationId, difyFiles as any);
      
      setConversationId(response.conversation_id);

      const botMsg: Message = {
        id: response.id || Date.now().toString(),
        role: 'assistant',
        content: response.answer,
        timestamp: Date.now(),
        // Mock suggestions if none provided, just for UI demo
        suggestedQuestions: mode === 'research' && !response.answer.includes('suggest') ? ['Tell me more', 'Any side effects?', 'Cite sources'] : []
      };

      setMessages(prev => [...prev, botMsg]);
    } catch (error) {
      console.error(error);
      const errorMsg: Message = {
        id: Date.now().toString(),
        role: 'system',
        content: "Error connecting to Neural Core. Please check connection.",
        timestamp: Date.now()
      };
      setMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      
      // UI Optimistic update
      const tempId = Date.now().toString();
      setFiles(prev => [...prev, {
        id: tempId,
        name: file.name,
        type: file.type.includes('image') ? 'image' : 'document',
        url: URL.createObjectURL(file)
      }]);

      try {
        // Upload to Dify
        // Note: In a real app we would get the user ID properly.
        const userId = localStorage.getItem('clara_user_id') || 'user_1';
        const uploadRes = await uploadFileToDify(apiKey, file, userId);
        
        // Update file with actual ID from Dify
        setFiles(prev => prev.map(f => f.id === tempId ? { ...f, id: uploadRes.id } : f));
      } catch (err) {
        console.error("Upload failed", err);
        setFiles(prev => prev.filter(f => f.id !== tempId)); // Remove on fail
        alert("Failed to upload file to secure server.");
      }
    }
  };

  // STT Handler
  const toggleRecording = () => {
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
    } else {
      if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
        alert("Speech recognition not supported in this browser.");
        return;
      }
      
      // @ts-ignore
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = false;
      recognitionRef.current.interimResults = false;
      recognitionRef.current.lang = ttsConfig.lang;

      recognitionRef.current.onstart = () => setIsRecording(true);
      recognitionRef.current.onend = () => setIsRecording(false);
      recognitionRef.current.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInputValue(prev => prev + (prev ? ' ' : '') + transcript);
      };

      recognitionRef.current.start();
    }
  };

  // TTS Handler
  const speak = (text: string) => {
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
    }
    if (!ttsConfig.enabled) return;

    const utterance = new SpeechSynthesisUtterance(text.replace(/[#*`]/g, '')); // Strip markdown
    utterance.voice = voices.find(v => v.voiceURI === ttsConfig.voiceURI) || null;
    utterance.rate = ttsConfig.rate;
    utterance.pitch = ttsConfig.pitch;
    
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);

    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  };

  // -- Render Helpers --

  const handleSuggestionClick = (suggestion: string) => {
     handleSendMessage(suggestion);
  };

  const renderMessageContent = (content: string) => {
     // Handle {{variable}} placeholders if any appear in UI
     const processed = content.replace(/\{\{(.*?)\}\}/g, '<span class="text-cyan-400 font-mono bg-cyan-950/50 px-1 rounded">$1</span>');
     
     return (
       <ReactMarkdown 
         className="prose prose-invert prose-p:text-sm prose-headings:text-cyan-500 prose-a:text-blue-400 prose-strong:text-cyan-100 max-w-none"
         components={{
             code: ({node, ...props}) => <code className="bg-slate-900 text-cyan-300 px-1 py-0.5 rounded font-mono text-xs" {...props} />
         }}
       >
         {processed}
       </ReactMarkdown>
     );
  };

  return (
    <div className="flex h-screen bg-[#020617] text-slate-200 font-sans overflow-hidden">
      
      {/* Sidebar / Settings */}
      <div className={`fixed inset-y-0 right-0 w-80 bg-slate-900/90 backdrop-blur-xl border-l border-slate-700 transform transition-transform duration-300 z-50 ${showSettings ? 'translate-x-0' : 'translate-x-full'}`}>
        <div className="p-6 h-full flex flex-col">
          <div className="flex justify-between items-center mb-8">
             <h2 className="font-display font-bold text-xl text-white">SYSTEM CONFIG</h2>
             <button onClick={() => setShowSettings(false)} className="text-slate-400 hover:text-white">
               <XMarkIcon className="w-6 h-6" />
             </button>
          </div>

          <div className="space-y-8 flex-1 overflow-y-auto">
            {/* TTS Settings */}
            <div className="space-y-4">
              <h3 className="text-xs font-mono uppercase tracking-widest text-cyan-500 flex items-center gap-2">
                <SpeakerWaveIcon className="w-4 h-4" /> Voice Synthesis
              </h3>
              
              <div className="flex items-center justify-between bg-slate-800 p-3 rounded-lg">
                <span className="text-sm">Enable TTS</span>
                <button 
                   onClick={() => setTtsConfig(p => ({...p, enabled: !p.enabled}))}
                   className={`w-10 h-5 rounded-full transition-colors relative ${ttsConfig.enabled ? 'bg-cyan-600' : 'bg-slate-600'}`}
                >
                  <span className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${ttsConfig.enabled ? 'left-6' : 'left-1'}`} />
                </button>
              </div>

              <div className="flex items-center justify-between bg-slate-800 p-3 rounded-lg">
                 <span className="text-sm">Auto Play</span>
                 <button 
                   onClick={() => setTtsConfig(p => ({...p, autoPlay: !p.autoPlay}))}
                   className={`w-10 h-5 rounded-full transition-colors relative ${ttsConfig.autoPlay ? 'bg-cyan-600' : 'bg-slate-600'}`}
                >
                  <span className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${ttsConfig.autoPlay ? 'left-6' : 'left-1'}`} />
                </button>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-slate-400">Voice Model</label>
                <select 
                  value={ttsConfig.voiceURI || ''}
                  onChange={(e) => setTtsConfig(p => ({...p, voiceURI: e.target.value}))}
                  className="w-full bg-slate-800 border border-slate-700 rounded-md p-2 text-sm focus:border-cyan-500 outline-none"
                >
                  {voices.map(v => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* STT Settings */}
            <div className="space-y-4">
              <h3 className="text-xs font-mono uppercase tracking-widest text-cyan-500 flex items-center gap-2">
                <MicrophoneIcon className="w-4 h-4" /> Input Matrix
              </h3>
              <div className="space-y-2">
                <label className="text-xs text-slate-400">Input Language</label>
                <select 
                   value={ttsConfig.lang}
                   onChange={(e) => setTtsConfig(p => ({...p, lang: e.target.value}))}
                   className="w-full bg-slate-800 border border-slate-700 rounded-md p-2 text-sm focus:border-cyan-500 outline-none"
                >
                  <option value="en-US">English (US)</option>
                  <option value="vi-VN">Vietnamese</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col max-w-5xl mx-auto w-full h-full relative">
        
        {/* Header */}
        <header className="flex items-center justify-between p-4 border-b border-slate-800/50 bg-[#020617]/80 backdrop-blur sticky top-0 z-20">
          <div className="flex items-center gap-3">
             <button onClick={onExit} className="p-2 hover:bg-slate-800 rounded-full transition-colors">
                <XMarkIcon className="w-5 h-5 text-slate-400" />
             </button>
             <div>
               <h1 className="font-display font-bold text-white text-lg tracking-wide">
                 {mode === 'research' ? 'CLARA RESEARCH' : 'CLARA SCRIBE'}
               </h1>
               <div className="flex items-center gap-2 text-xs font-mono text-cyan-500">
                 <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse"/>
                 ONLINE
               </div>
             </div>
          </div>
          
          <div className="flex items-center gap-2">
             {isSpeaking && (
                <button onClick={stopSpeaking} className="p-2 text-red-400 hover:bg-red-950/30 rounded-full animate-pulse">
                  <StopIcon className="w-5 h-5" />
                </button>
             )}
             <button 
               onClick={() => setShowSettings(true)}
               className="p-2 hover:bg-slate-800 rounded-full text-slate-400 hover:text-cyan-400 transition-colors"
             >
               <Cog6ToothIcon className="w-5 h-5" />
             </button>
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-6 scrollbar-hide">
          {messages.map((msg) => (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] md:max-w-[70%] flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                
                {/* Message Bubble */}
                <div 
                  className={`
                    p-4 rounded-2xl relative group
                    ${msg.role === 'user' 
                      ? 'bg-gradient-to-br from-cyan-600 to-blue-700 text-white rounded-tr-sm shadow-lg shadow-cyan-900/20' 
                      : 'bg-slate-800/50 border border-slate-700/50 text-slate-200 rounded-tl-sm'}
                  `}
                >
                  {msg.files && msg.files.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {msg.files.map((f, i) => (
                        <div key={i} className="flex items-center gap-2 bg-black/20 rounded px-2 py-1 text-xs">
                          <PaperClipIcon className="w-3 h-3" />
                          <span className="truncate max-w-[100px]">{f.name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  
                  <div className="text-sm md:text-base leading-relaxed">
                    {msg.role === 'system' 
                      ? <span className="text-red-400 font-mono text-xs">{msg.content}</span>
                      : renderMessageContent(msg.content)
                    }
                  </div>

                  {/* TTS Button for Assistant Messages */}
                  {msg.role === 'assistant' && (
                    <button 
                      onClick={() => speak(msg.content)}
                      className="absolute -bottom-6 left-0 text-slate-600 hover:text-cyan-400 opacity-0 group-hover:opacity-100 transition-opacity p-1"
                    >
                      <SpeakerWaveIcon className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Suggested Questions */}
                {msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {msg.suggestedQuestions.map((q, idx) => (
                      <button
                        key={idx}
                        onClick={() => handleSuggestionClick(q)}
                        className="text-xs border border-cyan-900/50 bg-cyan-950/20 text-cyan-400 px-3 py-1.5 rounded-full hover:bg-cyan-900/40 transition-colors flex items-center gap-1"
                      >
                         <ArrowPathIcon className="w-3 h-3" /> {q}
                      </button>
                    ))}
                  </div>
                )}
                
                <span className="text-[10px] text-slate-600 mt-1 font-mono px-1">
                  {new Date(msg.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                </span>
              </div>
            </div>
          ))}
          
          {isLoading && (
             <div className="flex justify-start">
                <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl rounded-tl-sm p-4 flex items-center gap-2">
                   <div className="w-2 h-2 bg-cyan-500 rounded-full animate-bounce" style={{animationDelay: '0s'}}></div>
                   <div className="w-2 h-2 bg-cyan-500 rounded-full animate-bounce" style={{animationDelay: '0.2s'}}></div>
                   <div className="w-2 h-2 bg-cyan-500 rounded-full animate-bounce" style={{animationDelay: '0.4s'}}></div>
                   <span className="text-xs font-mono text-cyan-500 ml-2">PROCESSING</span>
                </div>
             </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="p-4 md:p-6 bg-[#020617] relative z-20">
          <div className="glass-panel rounded-2xl p-2 flex flex-col gap-2 relative">
            
            {/* File Preview */}
            {files.length > 0 && (
              <div className="flex gap-2 px-2 pt-2">
                {files.map((f) => (
                  <div key={f.id} className="relative group">
                    <div className="w-16 h-16 rounded bg-slate-800 border border-slate-700 flex items-center justify-center overflow-hidden">
                      {f.type === 'image' ? <img src={f.url} alt={f.name} className="w-full h-full object-cover" /> : <DocumentTextIcon className="w-8 h-8 text-slate-500"/>}
                    </div>
                    <button 
                      onClick={() => setFiles(files.filter(file => file.id !== f.id))}
                      className="absolute -top-1 -right-1 bg-red-500 rounded-full p-0.5 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <XMarkIcon className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
               {/* Upload Button */}
               <button 
                 onClick={() => fileInputRef.current?.click()}
                 className="p-3 text-slate-400 hover:text-cyan-400 hover:bg-slate-800 rounded-xl transition-colors"
               >
                 <PaperClipIcon className="w-5 h-5" />
               </button>
               <input 
                 type="file" 
                 multiple 
                 className="hidden" 
                 ref={fileInputRef} 
                 onChange={handleFileUpload}
               />

               {/* Text Area */}
               <textarea
                 value={inputValue}
                 onChange={(e) => setInputValue(e.target.value)}
                 onKeyDown={(e) => {
                   if (e.key === 'Enter' && !e.shiftKey) {
                     e.preventDefault();
                     handleSendMessage();
                   }
                 }}
                 placeholder={mode === 'research' ? "Query medical database..." : "Input clinical notes..."}
                 className="flex-1 bg-transparent text-white placeholder-slate-600 focus:outline-none resize-none py-3 max-h-32 min-h-[48px] scrollbar-hide text-sm"
                 rows={1}
               />
               
               {/* STT Button */}
               <button 
                 onClick={toggleRecording}
                 className={`p-3 rounded-xl transition-all ${isRecording ? 'bg-red-500/20 text-red-500 animate-pulse' : 'text-slate-400 hover:text-cyan-400 hover:bg-slate-800'}`}
               >
                 <MicrophoneIcon className="w-5 h-5" />
               </button>

               {/* Send Button */}
               <button 
                 onClick={() => handleSendMessage()}
                 disabled={(!inputValue.trim() && files.length === 0) || isLoading}
                 className="p-3 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-cyan-900/20"
               >
                 <PaperAirplaneIcon className="w-5 h-5" />
               </button>
            </div>
          </div>
          <div className="text-center mt-2">
            <p className="text-[10px] text-slate-600 font-mono">
               CLARA AI can make mistakes. Verify with verified clinical guidelines.
            </p>
          </div>
        </div>

      </div>
    </div>
  );
};

export default ChatInterface;