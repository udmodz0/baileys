import { EventEmitter } from 'node:events';

export declare enum CallState {
    Initiating = "initiating",
    Ringing = "ringing",
    IncomingRinging = "incoming_ringing",
    Connecting = "connecting",
    Active = "active",
    OnHold = "on_hold",
    Ended = "ended"
}

export declare enum CallDirection {
    Outgoing = "outgoing",
    Incoming = "incoming"
}

export declare enum CallMediaType {
    Audio = "audio",
    Video = "video"
}

export declare enum EndCallReason {
    UserEnded = "user_ended",
    Declined = "declined",
    Timeout = "timeout",
    Busy = "busy",
    Cancelled = "cancelled",
    Failed = "failed",
    DoNotDisturb = "do_not_disturb",
    Unknown = "unknown"
}

export declare enum PayloadType {
    WhatsAppOpus = 120,
    H264 = 97
}

export interface VideoResolutionConfig {
    width: number;
    height: number;
    frameRate: number;
}

export declare const RESOLUTION_PRESETS: Record<string, VideoResolutionConfig>;

export interface PlaylistItemObject {
    video?: string;
    audio?: string;
    autoAdvance?: boolean;
}

export type PlaylistItem = string | PlaylistItemObject;

export interface VoipCallOptions {
    autoEndCall?: boolean;
    loop?: boolean;
    autoDowngrade?: boolean;
    startVideoOnFirst?: boolean;
    durationMs?: number;
    audioSource?: string;
    videoSource?: string;
    isVideo?: boolean;
    videoConfig?: VideoResolutionConfig;
}

export interface VoipOptions {
    ffprobePath?: string;
    voipLogLevel?: 'trace' | 'debug' | 'media' | 'info' | 'warn' | 'error' | 'silent';
    maxConcurrentCalls?: number;
    tmpDir?: string;
}

export interface IncomingCallInfo {
    callId: string;
    jid: string;
    creator: string;
    isVideo: boolean;
    canAccept: boolean;
    info: any;
}

export declare class VoipCall extends EventEmitter {
    readonly callId: string | null;
    readonly target: string | null;
    readonly isVideoDowngraded: boolean;
    readonly isSilenced: boolean;

    mute(value?: boolean): Promise<void> | void;
    raiseHand(value?: boolean): Promise<void> | void;
    shareScreen(value?: boolean): Promise<void> | void;
    react(emoji: string): boolean;
    upgradeToVideo(): Promise<void>;
    hangup(): Promise<void>;
    silent(value?: boolean): Promise<boolean>;
    end(): Promise<void>;
}

export declare class ActiveCall extends EventEmitter {
    readonly callId: string;
    coordinator: any;

    constructor(coordinator: any, callId: string, durationMs?: number);
    setMute(muted?: boolean): Promise<void>;
    raiseHand(raised?: boolean): Promise<void>;
    shareScreen(shared?: boolean): Promise<void>;
    react(reaction: string): boolean;
    upgradeToVideo(): Promise<void>;
    end(): Promise<void>;
    waitForEnd(): Promise<string>;
}

export interface VoipClientConfig {
    existingSocket?: any;
    socket?: any;
    sock?: any;
    conn?: any;
    voipLogLevel?: 'trace' | 'debug' | 'media' | 'info' | 'warn' | 'error' | 'silent';
    maxConcurrentCalls?: number;
}

export declare class VoipClient {
    constructor(config?: VoipClientConfig | any);
    readonly coordinator: any;
    readonly activeCalls: ActiveCall[];

    connect(): Promise<void>;
    connectWithSocket(socket: any): Promise<void>;
    attach(socket: any): Promise<void>;
    call(phoneNumber: string, opts?: VoipCallOptions): Promise<ActiveCall>;
    answer(callId: string, opts?: VoipCallOptions): Promise<ActiveCall>;
    acceptCall(callId: string, opts?: VoipCallOptions): Promise<ActiveCall>;
    disconnect(): void;
    resetCallState(): void;
}

export declare class WaVoipCoordinator extends EventEmitter {
    constructor(ctx: any, options?: any);
    getCall(callId: string): any;
    getCalls(): any[];
    startCall(params: any): Promise<string>;
    acceptCall(callId: string): Promise<void>;
    rejectCall(callId: string, reason?: string): Promise<void>;
    endCall(callId: string): Promise<void>;
    loadAudio(callId: string, filePath: string): Promise<void>;
    loadVideo(callId: string, filePath: string): Promise<void>;
    startVideoMidCall(callId: string): Promise<void>;
    stopVideoMidCall(callId: string, options?: any): Promise<void>;
    swapVideoSource(callId: string, filePath: string): Promise<void>;
    setMute(callId: string, mute: boolean): Promise<void>;
    raiseHand(callId: string, raised: boolean): Promise<void>;
    shareScreen(callId: string, shared: boolean): Promise<void>;
    react(callId: string, emoji: string): boolean;
    dispose(): void;
}

export declare class Voip {
    constructor(conn: any, opts?: VoipOptions);
    readonly calls: VoipCall[];
    readonly maxConcurrentCalls: number;
    readonly coordinator: WaVoipCoordinator | null;
    readonly incoming: any[];

    call(jid: string, media?: PlaylistItem | PlaylistItem[], resolution?: string | VideoResolutionConfig, options?: VoipCallOptions): Promise<VoipCall>;
    callMany(targets: string | string[], media?: PlaylistItem | PlaylistItem[], resolution?: string | VideoResolutionConfig, options?: VoipCallOptions): Promise<Array<{ jid: string; call?: VoipCall; error?: any }>>;
    accept(callId: string, media?: PlaylistItem | PlaylistItem[], resolution?: string | VideoResolutionConfig, options?: VoipCallOptions): Promise<VoipCall>;
    reject(callId: string, reason?: string): Promise<void>;
    listen(): Promise<this>;
    onIncoming(listener: (info: IncomingCallInfo) => void): () => void;
    on(event: string, listener: (...args: any[]) => void): this;
    off(event: string, listener: (...args: any[]) => void): this;
    acceptCall(callId: string): Promise<void>;
    rejectCall(callId: string, reason?: string): Promise<void>;
    hangup(callId: string): Promise<void>;
    end(force?: boolean): Promise<void>;
}

export declare function makeVoipClient(socket: any, options?: VoipClientConfig): VoipClient;

export default Voip;
