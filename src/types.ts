export interface WorkflowNode {
    id: string;
    type: string;
    left: string;
    top: string;
    width?: string;
    height?: string;
    title: string;
    src?: string;
}

export interface Connection {
    id: string;
    from: string;
    to: string;
    type: string;
    // Must the source finish before the target starts, or do they run at the same time?
    dependency?: 'finish_to_start' | 'concurrent';
}

export interface WorkflowState {
    nodes: WorkflowNode[];
    connections: Connection[];
}

export interface ViewState {
    x: number;
    y: number;
    scale: number;
}

export interface Point {
    x: number;
    y: number;
}
