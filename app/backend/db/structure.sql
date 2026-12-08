SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


--
-- Name: prevent_resource_usage_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_resource_usage_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'resource usage ledger rows are append-only';
END;
$$;


--
-- Name: prevent_standard_rate_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_standard_rate_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'published standard rates are immutable';
END;
$$;


--
-- Name: require_billable_material_node(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.require_billable_material_node() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE kind text;
BEGIN
  SELECT node_types.resource_kind INTO kind FROM workflow_nodes JOIN node_types ON node_types.id = workflow_nodes.node_type_id
    WHERE workflow_nodes.id = NEW.workflow_node_id;
  IF kind = 'annotation' THEN
    RAISE EXCEPTION 'annotations cannot carry materials';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: require_quanta_standard_rate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.require_quanta_standard_rate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE is_quanta_node boolean;
BEGIN
  SELECT is_quanta INTO is_quanta_node FROM node_types WHERE id = NEW.node_type_id;
  IF NOT COALESCE(is_quanta_node, false) THEN
    RAISE EXCEPTION 'standard rates can only be published for Quanta node types';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: validate_resource_usage_workflow(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_resource_usage_workflow() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM workflow_nodes WHERE id = NEW.workflow_node_id AND workflow_id = NEW.workflow_id) THEN
    RAISE EXCEPTION 'usage node must belong to workflow';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: validate_workflow_connection_endpoints(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_workflow_connection_endpoints() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM workflow_nodes WHERE id = NEW.from_node_id AND workflow_id = NEW.workflow_id)
    OR NOT EXISTS (SELECT 1 FROM workflow_nodes WHERE id = NEW.to_node_id AND workflow_id = NEW.workflow_id) THEN
    RAISE EXCEPTION 'connection endpoints must belong to workflow';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: validate_workflow_node_rate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_workflow_node_rate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE is_quanta_node boolean; custom_allowed boolean; kind text; rate_node_type uuid;
BEGIN
  SELECT is_quanta, allows_custom_rate, resource_kind INTO is_quanta_node, custom_allowed, kind FROM node_types WHERE id = NEW.node_type_id;
  IF NEW.custom_rate_amount IS NOT NULL AND (is_quanta_node OR NOT custom_allowed) THEN
    RAISE EXCEPTION 'custom rate is forbidden for this node type';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.custom_rate_unit IS DISTINCT FROM OLD.custom_rate_unit OR NEW.node_type_id IS DISTINCT FROM OLD.node_type_id THEN
    IF NEW.custom_rate_unit = 'per_project' AND kind IS DISTINCT FROM 'human' THEN
      RAISE EXCEPTION 'only human resources can be charged per project';
    END IF;
    IF kind = 'human' AND NEW.custom_rate_unit IS NOT NULL AND NEW.custom_rate_unit NOT IN ('per_hour', 'per_project') THEN
      RAISE EXCEPTION 'human resources are charged per hour or per project';
    END IF;
  END IF;
  IF NEW.standard_rate_id IS NOT NULL THEN
    SELECT node_type_id INTO rate_node_type FROM standard_rates WHERE id = NEW.standard_rate_id;
    IF NOT is_quanta_node OR rate_node_type IS DISTINCT FROM NEW.node_type_id THEN
      RAISE EXCEPTION 'standard rate must belong to the Quanta node type';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: ar_internal_metadata; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ar_internal_metadata (
    key character varying NOT NULL,
    value character varying,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);


--
-- Name: chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    user_id uuid NOT NULL,
    message text NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);


--
-- Name: chat_rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);


--
-- Name: chat_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    username character varying NOT NULL,
    user_code character varying NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);


--
-- Name: node_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.node_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key character varying NOT NULL,
    label character varying NOT NULL,
    is_quanta boolean DEFAULT false NOT NULL,
    allows_custom_rate boolean DEFAULT true NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    resource_kind character varying DEFAULT 'agentic'::character varying NOT NULL,
    palette_group character varying DEFAULT 'Other'::character varying NOT NULL,
    description text,
    default_rate_unit character varying,
    label_translations jsonb DEFAULT '{}'::jsonb NOT NULL,
    description_translations jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT node_types_annotation_unpriced CHECK ((((resource_kind)::text <> 'annotation'::text) OR ((is_quanta = false) AND (allows_custom_rate = false)))),
    CONSTRAINT node_types_default_rate_unit_check CHECK (((default_rate_unit IS NULL) OR ((default_rate_unit)::text = ANY (ARRAY[('per_hour'::character varying)::text, ('per_token'::character varying)::text, ('per_use'::character varying)::text, ('per_project'::character varying)::text])))),
    CONSTRAINT node_types_resource_kind_check CHECK (((resource_kind)::text = ANY (ARRAY[('agentic'::character varying)::text, ('human'::character varying)::text, ('annotation'::character varying)::text]))),
    CONSTRAINT quanta_rates_are_standard CHECK (((is_quanta = false) OR (allows_custom_rate = false)))
);


--
-- Name: resource_usages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.resource_usages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workflow_id uuid NOT NULL,
    workflow_node_id uuid NOT NULL,
    execution_id uuid NOT NULL,
    rate_source character varying NOT NULL,
    standard_rate_id uuid,
    rate_amount numeric(19,6) NOT NULL,
    rate_unit character varying NOT NULL,
    currency character varying(3) NOT NULL,
    quantity numeric(20,6) NOT NULL,
    cost_amount numeric(19,6) NOT NULL,
    occurred_at timestamp(6) without time zone NOT NULL,
    external_event_key character varying,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    CONSTRAINT resource_usages_currency_check CHECK (((currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT resource_usages_nonnegative CHECK (((rate_amount >= (0)::numeric) AND (quantity >= (0)::numeric) AND (cost_amount >= (0)::numeric))),
    CONSTRAINT resource_usages_source_check CHECK (((rate_source)::text = ANY (ARRAY[('standard'::character varying)::text, ('custom'::character varying)::text]))),
    CONSTRAINT resource_usages_unit_check CHECK (((rate_unit)::text = ANY (ARRAY[('per_hour'::character varying)::text, ('per_token'::character varying)::text, ('per_use'::character varying)::text, ('per_project'::character varying)::text])))
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


--
-- Name: standard_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.standard_rates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    node_type_id uuid NOT NULL,
    version integer NOT NULL,
    amount numeric(19,6) NOT NULL,
    unit character varying NOT NULL,
    currency character varying(3) NOT NULL,
    effective_at timestamp(6) without time zone NOT NULL,
    published_by_id uuid NOT NULL,
    change_note text,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    CONSTRAINT standard_rates_amount_nonnegative CHECK ((amount >= (0)::numeric)),
    CONSTRAINT standard_rates_currency_check CHECK (((currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT standard_rates_unit_check CHECK (((unit)::text = ANY (ARRAY[('per_hour'::character varying)::text, ('per_token'::character varying)::text, ('per_use'::character varying)::text])))
);


--
-- Name: tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid,
    owner_id uuid,
    name character varying(40) NOT NULL,
    color character varying(10) DEFAULT 'slate'::character varying NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    CONSTRAINT tags_one_workspace CHECK (((team_id IS NULL) <> (owner_id IS NULL)))
);


--
-- Name: team_memberships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_memberships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(10) NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    CONSTRAINT team_memberships_role_check CHECK (((role)::text = ANY ((ARRAY['owner'::character varying, 'editor'::character varying, 'viewer'::character varying])::text[])))
);


--
-- Name: teams; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teams (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(100) NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying NOT NULL,
    password_digest character varying NOT NULL,
    role character varying DEFAULT 'member'::character varying NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    CONSTRAINT users_role_check CHECK (((role)::text = ANY (ARRAY[('member'::character varying)::text, ('admin'::character varying)::text, ('executor'::character varying)::text])))
);


--
-- Name: workflow_activities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_activities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workflow_id uuid NOT NULL,
    revision bigint NOT NULL,
    actor_id uuid,
    action character varying(10) NOT NULL,
    subject_type character varying(20) NOT NULL,
    subject_id uuid,
    subject_label character varying(200),
    created_at timestamp(6) without time zone NOT NULL,
    CONSTRAINT workflow_activities_action_check CHECK (((action)::text = ANY ((ARRAY['created'::character varying, 'updated'::character varying, 'removed'::character varying])::text[])))
);


--
-- Name: workflow_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workflow_id uuid NOT NULL,
    from_node_id uuid NOT NULL,
    to_node_id uuid NOT NULL,
    connection_type character varying NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    dependency character varying DEFAULT 'concurrent'::character varying NOT NULL,
    in_conflict boolean DEFAULT false NOT NULL,
    CONSTRAINT workflow_connections_dependency_check CHECK (((dependency)::text = ANY (ARRAY[('finish_to_start'::character varying)::text, ('concurrent'::character varying)::text]))),
    CONSTRAINT workflow_connections_no_self_loop CHECK ((from_node_id <> to_node_id)),
    CONSTRAINT workflow_connections_type_check CHECK (((connection_type)::text = ANY (ARRAY[('data_flow'::character varying)::text, ('purple_dashed'::character varying)::text, ('blue_flow'::character varying)::text, ('green_flow'::character varying)::text, ('orange_flow'::character varying)::text, ('red_flow'::character varying)::text, ('resource_sharing'::character varying)::text, ('review'::character varying)::text])))
);


--
-- Name: workflow_exchange_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_exchange_rates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workflow_id uuid NOT NULL,
    currency character varying(3) NOT NULL,
    rate numeric(24,12) NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    CONSTRAINT exchange_rates_currency_check CHECK (((currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT exchange_rates_rate_positive CHECK ((rate > (0)::numeric))
);


--
-- Name: workflow_node_materials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_node_materials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workflow_node_id uuid NOT NULL,
    title character varying NOT NULL,
    description text,
    unit_cost numeric(19,6) NOT NULL,
    currency character varying(3) DEFAULT 'USD'::character varying NOT NULL,
    quantity numeric(20,6) DEFAULT 1.0 NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    CONSTRAINT materials_currency_check CHECK (((currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT materials_quantity_nonnegative CHECK ((quantity >= (0)::numeric)),
    CONSTRAINT materials_title_present CHECK ((length(btrim((title)::text)) > 0)),
    CONSTRAINT materials_unit_cost_nonnegative CHECK ((unit_cost >= (0)::numeric))
);


--
-- Name: workflow_node_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_node_tags (
    workflow_node_id uuid NOT NULL,
    tag_id uuid NOT NULL
);


--
-- Name: workflow_nodes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_nodes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workflow_id uuid NOT NULL,
    node_type_id uuid NOT NULL,
    client_key character varying NOT NULL,
    title character varying,
    position_x numeric(12,3) DEFAULT 0.0 NOT NULL,
    position_y numeric(12,3) DEFAULT 0.0 NOT NULL,
    width numeric(12,3),
    height numeric(12,3),
    custom_rate_amount numeric(19,6),
    custom_rate_unit character varying,
    custom_rate_currency character varying(3),
    standard_rate_id uuid,
    estimated_quantity numeric(20,6),
    estimated_quantity_unit character varying,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    planned_start_on date,
    planned_end_on date,
    estimate_status character varying(20) DEFAULT 'MISSING_RATE'::character varying NOT NULL,
    estimated_cost numeric(26,6),
    estimated_cost_currency character varying(3),
    task_status character varying(12) DEFAULT 'not_started'::character varying NOT NULL,
    task_priority character varying(8) DEFAULT 'normal'::character varying NOT NULL,
    assignee_id uuid,
    notes text,
    CONSTRAINT workflow_nodes_custom_amount_nonnegative CHECK (((custom_rate_amount IS NULL) OR (custom_rate_amount >= (0)::numeric))),
    CONSTRAINT workflow_nodes_custom_currency_check CHECK (((custom_rate_currency IS NULL) OR ((custom_rate_currency)::text ~ '^[A-Z]{3}$'::text))),
    CONSTRAINT workflow_nodes_custom_rate_complete CHECK ((((custom_rate_amount IS NULL) AND (custom_rate_unit IS NULL) AND (custom_rate_currency IS NULL)) OR ((custom_rate_amount IS NOT NULL) AND (custom_rate_unit IS NOT NULL) AND (custom_rate_currency IS NOT NULL)))),
    CONSTRAINT workflow_nodes_custom_unit_check CHECK (((custom_rate_unit IS NULL) OR ((custom_rate_unit)::text = ANY (ARRAY[('per_hour'::character varying)::text, ('per_token'::character varying)::text, ('per_use'::character varying)::text, ('per_project'::character varying)::text])))),
    CONSTRAINT workflow_nodes_height_positive CHECK (((height IS NULL) OR (height > (0)::numeric))),
    CONSTRAINT workflow_nodes_notes_length CHECK (((notes IS NULL) OR (length(notes) <= 10000))),
    CONSTRAINT workflow_nodes_planned_dates_ordered CHECK (((planned_end_on IS NULL) OR (planned_end_on >= planned_start_on))),
    CONSTRAINT workflow_nodes_planned_dates_paired CHECK (((planned_start_on IS NULL) = (planned_end_on IS NULL))),
    CONSTRAINT workflow_nodes_quantity_nonnegative CHECK (((estimated_quantity IS NULL) OR (estimated_quantity >= (0)::numeric))),
    CONSTRAINT workflow_nodes_quantity_unit_check CHECK (((estimated_quantity_unit IS NULL) OR ((estimated_quantity_unit)::text = ANY (ARRAY[('seconds'::character varying)::text, ('tokens'::character varying)::text, ('uses'::character varying)::text])))),
    CONSTRAINT workflow_nodes_task_priority_check CHECK (((task_priority)::text = ANY ((ARRAY['low'::character varying, 'normal'::character varying, 'high'::character varying, 'urgent'::character varying])::text[]))),
    CONSTRAINT workflow_nodes_task_status_check CHECK (((task_status)::text = ANY ((ARRAY['not_started'::character varying, 'in_progress'::character varying, 'blocked'::character varying, 'done'::character varying])::text[]))),
    CONSTRAINT workflow_nodes_width_positive CHECK (((width IS NULL) OR (width > (0)::numeric)))
);


--
-- Name: workflows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    name character varying NOT NULL,
    currency character varying(3) DEFAULT 'USD'::character varying NOT NULL,
    lock_version integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    description text,
    planned_start_on date,
    planned_end_on date,
    team_id uuid,
    revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT workflows_currency_check CHECK (((currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT workflows_planned_dates_ordered CHECK (((planned_start_on IS NULL) OR (planned_end_on IS NULL) OR (planned_end_on >= planned_start_on)))
);


--
-- Name: ar_internal_metadata ar_internal_metadata_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ar_internal_metadata
    ADD CONSTRAINT ar_internal_metadata_pkey PRIMARY KEY (key);


--
-- Name: chat_messages chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);


--
-- Name: chat_rooms chat_rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_rooms
    ADD CONSTRAINT chat_rooms_pkey PRIMARY KEY (id);


--
-- Name: chat_users chat_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_users
    ADD CONSTRAINT chat_users_pkey PRIMARY KEY (id);


--
-- Name: node_types node_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.node_types
    ADD CONSTRAINT node_types_pkey PRIMARY KEY (id);


--
-- Name: resource_usages resource_usages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_usages
    ADD CONSTRAINT resource_usages_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: standard_rates standard_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.standard_rates
    ADD CONSTRAINT standard_rates_pkey PRIMARY KEY (id);


--
-- Name: tags tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_pkey PRIMARY KEY (id);


--
-- Name: team_memberships team_memberships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_memberships
    ADD CONSTRAINT team_memberships_pkey PRIMARY KEY (id);


--
-- Name: teams teams_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: workflow_activities workflow_activities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_activities
    ADD CONSTRAINT workflow_activities_pkey PRIMARY KEY (id);


--
-- Name: workflow_connections workflow_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_connections
    ADD CONSTRAINT workflow_connections_pkey PRIMARY KEY (id);


--
-- Name: workflow_exchange_rates workflow_exchange_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_exchange_rates
    ADD CONSTRAINT workflow_exchange_rates_pkey PRIMARY KEY (id);


--
-- Name: workflow_node_materials workflow_node_materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_node_materials
    ADD CONSTRAINT workflow_node_materials_pkey PRIMARY KEY (id);


--
-- Name: workflow_nodes workflow_nodes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_nodes
    ADD CONSTRAINT workflow_nodes_pkey PRIMARY KEY (id);


--
-- Name: workflows workflows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflows
    ADD CONSTRAINT workflows_pkey PRIMARY KEY (id);


--
-- Name: index_chat_messages_on_room_id_and_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_chat_messages_on_room_id_and_created_at ON public.chat_messages USING btree (room_id, created_at);


--
-- Name: index_chat_messages_on_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_chat_messages_on_user_id ON public.chat_messages USING btree (user_id);


--
-- Name: index_chat_users_on_user_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_chat_users_on_user_code ON public.chat_users USING btree (user_code);


--
-- Name: index_node_types_on_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_node_types_on_key ON public.node_types USING btree (key);


--
-- Name: index_resource_usages_on_external_event_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_resource_usages_on_external_event_key ON public.resource_usages USING btree (external_event_key) WHERE (external_event_key IS NOT NULL);


--
-- Name: index_resource_usages_on_standard_rate_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_resource_usages_on_standard_rate_id ON public.resource_usages USING btree (standard_rate_id);


--
-- Name: index_resource_usages_on_workflow_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_resource_usages_on_workflow_id ON public.resource_usages USING btree (workflow_id);


--
-- Name: index_resource_usages_on_workflow_id_and_occurred_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_resource_usages_on_workflow_id_and_occurred_at ON public.resource_usages USING btree (workflow_id, occurred_at);


--
-- Name: index_resource_usages_on_workflow_node_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_resource_usages_on_workflow_node_id ON public.resource_usages USING btree (workflow_node_id);


--
-- Name: index_resource_usages_on_workflow_node_id_and_occurred_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_resource_usages_on_workflow_node_id_and_occurred_at ON public.resource_usages USING btree (workflow_node_id, occurred_at);


--
-- Name: index_standard_rates_on_node_type_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_standard_rates_on_node_type_id ON public.standard_rates USING btree (node_type_id);


--
-- Name: index_standard_rates_on_node_type_id_and_effective_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_standard_rates_on_node_type_id_and_effective_at ON public.standard_rates USING btree (node_type_id, effective_at);


--
-- Name: index_standard_rates_on_node_type_id_and_version; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_standard_rates_on_node_type_id_and_version ON public.standard_rates USING btree (node_type_id, version);


--
-- Name: index_standard_rates_on_published_by_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_standard_rates_on_published_by_id ON public.standard_rates USING btree (published_by_id);


--
-- Name: index_tags_on_owner_and_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_tags_on_owner_and_name ON public.tags USING btree (owner_id, lower((name)::text)) WHERE (team_id IS NULL);


--
-- Name: index_tags_on_team_and_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_tags_on_team_and_name ON public.tags USING btree (team_id, lower((name)::text)) WHERE (team_id IS NOT NULL);


--
-- Name: index_team_memberships_on_team_id_and_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_team_memberships_on_team_id_and_user_id ON public.team_memberships USING btree (team_id, user_id);


--
-- Name: index_team_memberships_on_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_team_memberships_on_user_id ON public.team_memberships USING btree (user_id);


--
-- Name: index_users_on_lower_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_users_on_lower_email ON public.users USING btree (lower((email)::text));


--
-- Name: index_workflow_activities_on_workflow_id_and_revision; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_activities_on_workflow_id_and_revision ON public.workflow_activities USING btree (workflow_id, revision);


--
-- Name: index_workflow_connections_in_conflict; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_connections_in_conflict ON public.workflow_connections USING btree (workflow_id) WHERE in_conflict;


--
-- Name: index_workflow_connections_on_endpoints; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_workflow_connections_on_endpoints ON public.workflow_connections USING btree (workflow_id, from_node_id, to_node_id);


--
-- Name: index_workflow_connections_on_from_node_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_connections_on_from_node_id ON public.workflow_connections USING btree (from_node_id);


--
-- Name: index_workflow_connections_on_to_node_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_connections_on_to_node_id ON public.workflow_connections USING btree (to_node_id);


--
-- Name: index_workflow_connections_on_workflow_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_connections_on_workflow_id ON public.workflow_connections USING btree (workflow_id);


--
-- Name: index_workflow_exchange_rates_on_workflow_id_and_currency; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_workflow_exchange_rates_on_workflow_id_and_currency ON public.workflow_exchange_rates USING btree (workflow_id, currency);


--
-- Name: index_workflow_node_materials_on_workflow_node_id_and_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_node_materials_on_workflow_node_id_and_position ON public.workflow_node_materials USING btree (workflow_node_id, "position");


--
-- Name: index_workflow_node_tags_on_tag_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_node_tags_on_tag_id ON public.workflow_node_tags USING btree (tag_id);


--
-- Name: index_workflow_node_tags_on_workflow_node_id_and_tag_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_workflow_node_tags_on_workflow_node_id_and_tag_id ON public.workflow_node_tags USING btree (workflow_node_id, tag_id);


--
-- Name: index_workflow_nodes_on_assignee_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_nodes_on_assignee_id ON public.workflow_nodes USING btree (assignee_id);


--
-- Name: index_workflow_nodes_on_node_type_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_nodes_on_node_type_id ON public.workflow_nodes USING btree (node_type_id);


--
-- Name: index_workflow_nodes_on_standard_rate_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_nodes_on_standard_rate_id ON public.workflow_nodes USING btree (standard_rate_id);


--
-- Name: index_workflow_nodes_on_workflow_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_nodes_on_workflow_id ON public.workflow_nodes USING btree (workflow_id);


--
-- Name: index_workflow_nodes_on_workflow_id_and_client_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX index_workflow_nodes_on_workflow_id_and_client_key ON public.workflow_nodes USING btree (workflow_id, client_key);


--
-- Name: index_workflow_nodes_on_workflow_id_and_node_type_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_nodes_on_workflow_id_and_node_type_id ON public.workflow_nodes USING btree (workflow_id, node_type_id);


--
-- Name: index_workflow_nodes_on_workflow_id_and_task_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflow_nodes_on_workflow_id_and_task_status ON public.workflow_nodes USING btree (workflow_id, task_status);


--
-- Name: index_workflows_on_owner_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflows_on_owner_id ON public.workflows USING btree (owner_id);


--
-- Name: index_workflows_on_team_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX index_workflows_on_team_id ON public.workflows USING btree (team_id);


--
-- Name: resource_usages resource_usages_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER resource_usages_append_only BEFORE DELETE OR UPDATE ON public.resource_usages FOR EACH ROW EXECUTE FUNCTION public.prevent_resource_usage_mutation();


--
-- Name: resource_usages resource_usages_workflow_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER resource_usages_workflow_guard BEFORE INSERT ON public.resource_usages FOR EACH ROW EXECUTE FUNCTION public.validate_resource_usage_workflow();


--
-- Name: standard_rates standard_rates_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER standard_rates_immutable BEFORE DELETE OR UPDATE ON public.standard_rates FOR EACH ROW EXECUTE FUNCTION public.prevent_standard_rate_mutation();


--
-- Name: standard_rates standard_rates_quanta_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER standard_rates_quanta_guard BEFORE INSERT OR UPDATE OF node_type_id ON public.standard_rates FOR EACH ROW EXECUTE FUNCTION public.require_quanta_standard_rate();


--
-- Name: workflow_connections workflow_connections_endpoint_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER workflow_connections_endpoint_guard BEFORE INSERT OR UPDATE OF workflow_id, from_node_id, to_node_id ON public.workflow_connections FOR EACH ROW EXECUTE FUNCTION public.validate_workflow_connection_endpoints();


--
-- Name: workflow_node_materials workflow_node_materials_billable_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER workflow_node_materials_billable_guard BEFORE INSERT OR UPDATE OF workflow_node_id ON public.workflow_node_materials FOR EACH ROW EXECUTE FUNCTION public.require_billable_material_node();


--
-- Name: workflow_nodes workflow_nodes_rate_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER workflow_nodes_rate_guard BEFORE INSERT OR UPDATE OF node_type_id, custom_rate_amount, custom_rate_unit, custom_rate_currency, standard_rate_id ON public.workflow_nodes FOR EACH ROW EXECUTE FUNCTION public.validate_workflow_node_rate();


--
-- Name: workflow_nodes fk_rails_1dc8c6ccd1; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_nodes
    ADD CONSTRAINT fk_rails_1dc8c6ccd1 FOREIGN KEY (assignee_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: workflow_connections fk_rails_291442e504; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_connections
    ADD CONSTRAINT fk_rails_291442e504 FOREIGN KEY (to_node_id) REFERENCES public.workflow_nodes(id) ON DELETE CASCADE;


--
-- Name: workflow_activities fk_rails_2aab817c4a; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_activities
    ADD CONSTRAINT fk_rails_2aab817c4a FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;


--
-- Name: chat_messages fk_rails_35c7aa84be; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT fk_rails_35c7aa84be FOREIGN KEY (room_id) REFERENCES public.chat_rooms(id) ON DELETE CASCADE;


--
-- Name: workflows fk_rails_408c92935b; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflows
    ADD CONSTRAINT fk_rails_408c92935b FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: workflow_connections fk_rails_579b5ef455; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_connections
    ADD CONSTRAINT fk_rails_579b5ef455 FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;


--
-- Name: team_memberships fk_rails_5aba9331a7; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_memberships
    ADD CONSTRAINT fk_rails_5aba9331a7 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: team_memberships fk_rails_61c29b529e; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_memberships
    ADD CONSTRAINT fk_rails_61c29b529e FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;


--
-- Name: workflow_connections fk_rails_67ce48403b; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_connections
    ADD CONSTRAINT fk_rails_67ce48403b FOREIGN KEY (from_node_id) REFERENCES public.workflow_nodes(id) ON DELETE CASCADE;


--
-- Name: tags fk_rails_75b1b83db2; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT fk_rails_75b1b83db2 FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: workflow_nodes fk_rails_76933902b7; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_nodes
    ADD CONSTRAINT fk_rails_76933902b7 FOREIGN KEY (standard_rate_id) REFERENCES public.standard_rates(id);


--
-- Name: workflow_nodes fk_rails_7742fb4f87; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_nodes
    ADD CONSTRAINT fk_rails_7742fb4f87 FOREIGN KEY (node_type_id) REFERENCES public.node_types(id);


--
-- Name: workflow_exchange_rates fk_rails_7c74b51fd9; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_exchange_rates
    ADD CONSTRAINT fk_rails_7c74b51fd9 FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;


--
-- Name: workflow_nodes fk_rails_7d474ab4fd; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_nodes
    ADD CONSTRAINT fk_rails_7d474ab4fd FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;


--
-- Name: standard_rates fk_rails_85331a67fc; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.standard_rates
    ADD CONSTRAINT fk_rails_85331a67fc FOREIGN KEY (node_type_id) REFERENCES public.node_types(id);


--
-- Name: standard_rates fk_rails_8753dd155d; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.standard_rates
    ADD CONSTRAINT fk_rails_8753dd155d FOREIGN KEY (published_by_id) REFERENCES public.users(id);


--
-- Name: workflow_node_materials fk_rails_8b118cfe31; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_node_materials
    ADD CONSTRAINT fk_rails_8b118cfe31 FOREIGN KEY (workflow_node_id) REFERENCES public.workflow_nodes(id) ON DELETE CASCADE;


--
-- Name: chat_messages fk_rails_918ef7acc4; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT fk_rails_918ef7acc4 FOREIGN KEY (user_id) REFERENCES public.chat_users(id);


--
-- Name: workflow_node_tags fk_rails_978db1c4c2; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_node_tags
    ADD CONSTRAINT fk_rails_978db1c4c2 FOREIGN KEY (workflow_node_id) REFERENCES public.workflow_nodes(id) ON DELETE CASCADE;


--
-- Name: workflow_node_tags fk_rails_a72ed115db; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_node_tags
    ADD CONSTRAINT fk_rails_a72ed115db FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE CASCADE;


--
-- Name: resource_usages fk_rails_a73486c31f; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_usages
    ADD CONSTRAINT fk_rails_a73486c31f FOREIGN KEY (workflow_id) REFERENCES public.workflows(id);


--
-- Name: resource_usages fk_rails_bfca73b022; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_usages
    ADD CONSTRAINT fk_rails_bfca73b022 FOREIGN KEY (standard_rate_id) REFERENCES public.standard_rates(id);


--
-- Name: workflow_activities fk_rails_c655611670; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_activities
    ADD CONSTRAINT fk_rails_c655611670 FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: resource_usages fk_rails_d27104a239; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_usages
    ADD CONSTRAINT fk_rails_d27104a239 FOREIGN KEY (workflow_node_id) REFERENCES public.workflow_nodes(id);


--
-- Name: tags fk_rails_e39f546aa9; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT fk_rails_e39f546aa9 FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;


--
-- Name: workflows fk_rails_e49c081417; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflows
    ADD CONSTRAINT fk_rails_e49c081417 FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--

SET search_path TO "$user", public;

INSERT INTO "schema_migrations" (version) VALUES
('20261215000000'),
('20261214000000'),
('20261213000000'),
('20261212000000'),
('20261211000000'),
('20261210000000'),
('20261209000000'),
('20261208000000'),
('20261207000000'),
('20261114000000');
