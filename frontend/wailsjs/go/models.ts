export namespace acp {
	
	export class AuthMethod {
	    id: string;
	    name: string;
	    description?: string;
	
	    static createFrom(source: any = {}) {
	        return new AuthMethod(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	    }
	}
	export class ModelInfo {
	    id: string;
	    name: string;
	    description?: string;
	
	    static createFrom(source: any = {}) {
	        return new ModelInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	    }
	}

}

export namespace main {
	
	export class Account {
	    signedIn: boolean;
	    email: string;
	
	    static createFrom(source: any = {}) {
	        return new Account(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.signedIn = source["signedIn"];
	        this.email = source["email"];
	    }
	}
	export class AgentConfig {
	    id: string;
	    name: string;
	    command: string;
	    args: string[];
	    env?: Record<string, string>;
	    model?: string;
	    models?: acp.ModelInfo[];
	
	    static createFrom(source: any = {}) {
	        return new AgentConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.command = source["command"];
	        this.args = source["args"];
	        this.env = source["env"];
	        this.model = source["model"];
	        this.models = this.convertValues(source["models"], acp.ModelInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AgentStatus {
	    state: string;
	    agentId: string;
	    name: string;
	    message?: string;
	    authMethods?: acp.AuthMethod[];
	    images: boolean;
	    model?: string;
	    models?: acp.ModelInfo[];
	
	    static createFrom(source: any = {}) {
	        return new AgentStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.state = source["state"];
	        this.agentId = source["agentId"];
	        this.name = source["name"];
	        this.message = source["message"];
	        this.authMethods = this.convertValues(source["authMethods"], acp.AuthMethod);
	        this.images = source["images"];
	        this.model = source["model"];
	        this.models = this.convertValues(source["models"], acp.ModelInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CloudProject {
	    id: string;
	    name: string;
	    modified: number;
	    dir: string;
	    files: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new CloudProject(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.modified = source["modified"];
	        this.dir = source["dir"];
	        this.files = source["files"];
	    }
	}
	export class CloudStatus {
	    dir: string;
	    state: string;
	    message: string;
	    syncedAt: number;
	    conflicts: string[];
	    skipped: string[];
	
	    static createFrom(source: any = {}) {
	        return new CloudStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dir = source["dir"];
	        this.state = source["state"];
	        this.message = source["message"];
	        this.syncedAt = source["syncedAt"];
	        this.conflicts = source["conflicts"];
	        this.skipped = source["skipped"];
	    }
	}
	export class ExternalMCP {
	    enabled: boolean;
	    port?: number;
	    token?: string;
	
	    static createFrom(source: any = {}) {
	        return new ExternalMCP(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.port = source["port"];
	        this.token = source["token"];
	    }
	}
	export class MCPStatus {
	    enabled: boolean;
	    running: boolean;
	    url: string;
	    token: string;
	    bridge: string;
	    error: string;
	    note: string;
	    client: string;
	    tool: string;
	    lastUsed: number;
	
	    static createFrom(source: any = {}) {
	        return new MCPStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.running = source["running"];
	        this.url = source["url"];
	        this.token = source["token"];
	        this.bridge = source["bridge"];
	        this.error = source["error"];
	        this.note = source["note"];
	        this.client = source["client"];
	        this.tool = source["tool"];
	        this.lastUsed = source["lastUsed"];
	    }
	}
	export class ProjectInfo {
	    dir: string;
	    name: string;
	    files: Record<string, string>;
	    created: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ProjectInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dir = source["dir"];
	        this.name = source["name"];
	        this.files = source["files"];
	        this.created = source["created"];
	    }
	}
	export class ProjectPreview {
	    dir: string;
	    name: string;
	    files: Record<string, string>;
	    modified: number;
	
	    static createFrom(source: any = {}) {
	        return new ProjectPreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dir = source["dir"];
	        this.name = source["name"];
	        this.files = source["files"];
	        this.modified = source["modified"];
	    }
	}
	export class PromptInput {
	    text: string;
	    images: string[];
	
	    static createFrom(source: any = {}) {
	        return new PromptInput(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.text = source["text"];
	        this.images = source["images"];
	    }
	}
	export class Settings {
	    agents: AgentConfig[];
	    recent: string[];
	    autoApprove: boolean;
	    lastAgent: string;
	    cloudDirs?: Record<string, string>;
	    mcp: ExternalMCP;
	    noUpdateCheck?: boolean;
	    skippedVersion?: string;
	
	    static createFrom(source: any = {}) {
	        return new Settings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agents = this.convertValues(source["agents"], AgentConfig);
	        this.recent = source["recent"];
	        this.autoApprove = source["autoApprove"];
	        this.lastAgent = source["lastAgent"];
	        this.cloudDirs = source["cloudDirs"];
	        this.mcp = this.convertValues(source["mcp"], ExternalMCP);
	        this.noUpdateCheck = source["noUpdateCheck"];
	        this.skippedVersion = source["skippedVersion"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class UpdateStatus {
	    state: string;
	    current: string;
	    latest?: string;
	    name?: string;
	    notes?: string;
	    url?: string;
	    date?: string;
	    size?: number;
	    progress: number;
	    error?: string;
	    message?: string;
	    checkedAt?: number;
	    skipped: boolean;
	    autoCheck: boolean;
	    dev: boolean;
	
	    static createFrom(source: any = {}) {
	        return new UpdateStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.state = source["state"];
	        this.current = source["current"];
	        this.latest = source["latest"];
	        this.name = source["name"];
	        this.notes = source["notes"];
	        this.url = source["url"];
	        this.date = source["date"];
	        this.size = source["size"];
	        this.progress = source["progress"];
	        this.error = source["error"];
	        this.message = source["message"];
	        this.checkedAt = source["checkedAt"];
	        this.skipped = source["skipped"];
	        this.autoCheck = source["autoCheck"];
	        this.dev = source["dev"];
	    }
	}

}

export namespace skills {
	
	export class Skill {
	    name: string;
	    description: string;
	    body: string;
	    content: string;
	    source: string;
	    overrides: boolean;
	    enabled: boolean;
	    path: string;
	
	    static createFrom(source: any = {}) {
	        return new Skill(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.description = source["description"];
	        this.body = source["body"];
	        this.content = source["content"];
	        this.source = source["source"];
	        this.overrides = source["overrides"];
	        this.enabled = source["enabled"];
	        this.path = source["path"];
	    }
	}

}

