# frozen_string_literal: true

# motu's LAB PROTOCOL, the product's side, for a Ruby runtime (docs/proposals/lab-protocol.md).
#
# The Ruby twin of `createLab` in packages/lab/src/adapter.mjs: register the states the product can
# be put into, the actions it takes and the facts it reports — the manifest is built from exactly
# those registrations, never kept beside them.
#
# BETWEEN FRAMES. Socket threads only QUEUE requests; every request is handled in `lab.frame`, which
# the product calls once per frame at a point where its state is coherent (PSDK: the same
# `post_update_internal` its own terminal evaluates commands in). `settled` conditions are re-checked
# there too, so `enter` answers only once the state has actually landed.
#
# OVER TCP, on 127.0.0.1 only. A game owns its stdin and stdout (PSDK's terminal reads commands from
# one and prints to the other), so the protocol never shares them. The port is chosen by the system
# unless MOTU_LAB_PORT says otherwise, and announced in the file MOTU_LAB_PORT_FILE names — which is
# how `motu lab --spawn … --tcp` finds a product it just started.
#
# A LAB IS A CHEAT CONSOLE: it sets state directly. It starts only when the product asks for it, and
# the product must keep it out of release builds.
#
# Standard library only (json, socket).

require 'json'
require 'socket'

module MotuLab
  PROTOCOL = 1
  VERBS = %w[describe enter fire advance read subscribe unsubscribe reset].freeze

  # Raised by a handler: the params were well-typed and this product still cannot honour them.
  class Refuse < StandardError
    attr_reader :param

    def initialize(message, param = nil)
      super(message)
      @param = param
    end
  end

  # The manifest's type language — the same as types.mjs: 'int' 'number' 'string' 'bool' 'json',
  # 'T?', enums (arrays), records (hashes), { 'list' => T }, { 'optional' => T }, { 'record' => {…} }.
  module Types
    SCALARS = %w[int number string bool json].freeze

    module_function

    # Every way `value` disagrees with `type`, as "path: why". Empty means it conforms.
    def check(type, value, path = 'params')
      errors = []
      walk(normalize(type), value, path, errors)
      errors
    end

    def normalize(type)
      case type
      when String
        return { kind: :optional, of: normalize(type[0..-2]) } if type.end_with?('?')
        raise ArgumentError, "#{type.inspect} is not a type" unless SCALARS.include?(type)

        { kind: :scalar, name: type }
      when Array then { kind: :enum, values: type }
      when Hash
        keys = type.keys.map(&:to_s)
        if keys == ['list'] then { kind: :list, of: normalize(type.values.first) }
        elsif keys == ['optional'] then { kind: :optional, of: normalize(type.values.first) }
        elsif keys == ['record'] then record(type.values.first)
        else record(type)
        end
      else raise ArgumentError, "#{type.inspect} is not a type"
      end
    end

    def record(fields)
      { kind: :record, fields: fields.to_h { |k, t| [k.to_s, normalize(t)] } }
    end

    def walk(t, v, path, errors)
      case t[:kind]
      when :optional
        walk(t[:of], v, path, errors) unless v.nil?
      when :scalar
        return errors << "#{path}: required #{t[:name]} is missing" if v.nil?

        ok = case t[:name]
             when 'int' then v.is_a?(Integer)
             when 'number' then v.is_a?(Numeric)
             when 'string' then v.is_a?(String)
             when 'bool' then v == true || v == false
             else true
             end
        errors << "#{path}: wants #{t[:name] == 'int' ? 'an int' : "a #{t[:name]}"}, got #{v.to_json}" unless ok
      when :enum
        errors << "#{path}: wants one of #{t[:values].map(&:to_json).join(', ')}, got #{v.to_json}" unless t[:values].include?(v)
      when :list
        return errors << "#{path}: wants a list, got #{v.to_json}" unless v.is_a?(Array)

        v.each_with_index { |item, i| walk(t[:of], item, "#{path}[#{i}]", errors) }
      when :record
        return errors << "#{path}: wants a record, got #{v.to_json}" unless v.is_a?(Hash)

        t[:fields].each { |k, ft| walk(ft, v[k], "#{path}.#{k}", errors) }
        (v.keys - t[:fields].keys).each { |k| errors << "#{path}.#{k}: is not a field of this record" }
      end
    end
  end

  # One registration point per product. `MotuLab.current` is the one the frame hook drives.
  class << self
    attr_accessor :current
  end

  class Lab
    attr_reader :port

    # frame: a callable answering the product's step number — declares the `frames` capability.
    def initialize(product:, frame: nil, settle_deadline: 5.0, log: $stderr)
      @product = product
      @frame = frame
      @settle_deadline = settle_deadline
      @log = log
      @states = {}
      @actions = {}
      @facts = {}
      @reset = nil
      @advance = nil
      @queue = Thread::Queue.new
      @settling = []
      @peers = []
      @peers_lock = Mutex.new
    end

    # +note+: one line for a person, what this state or action is. Not a keyword: params may be written without braces.
    def state(name, params = {}, note = nil, &enter)
      Types.normalize({ 'record' => params })
      @states[name.to_s] = { params: params, note: note, enter: enter }
      self
    end

    # +about+: 'calls', the outside calls it changes the answers of; 'setting', the fact that says what it was last set to.
    def action(name, params = {}, note = nil, about = {}, &fire)
      Types.normalize({ 'record' => params })
      @actions[name.to_s] = { params: params, note: note, about: about.transform_keys(&:to_s), fire: fire }
      self
    end

    def fact(name, type, push: false, &read)
      Types.normalize(type)
      @facts[name.to_s] = { type: type, push: push, read: read }
      self
    end

    def reset(&blk)
      @reset = blk
      self
    end

    def advance(&blk)
      @advance = blk
      self
    end

    def manifest
      caps = []
      caps << 'reset' if @reset
      caps << 'advance' if @advance
      caps << 'frames' if @frame
      {
        'protocol' => PROTOCOL,
        'product' => @product,
        'states' => @states.transform_values { |s| { 'params' => s[:params], 'note' => s[:note] }.compact },
        'actions' => @actions.transform_values { |a| { 'params' => a[:params], 'note' => a[:note], 'calls' => a[:about]['calls'], 'setting' => a[:about]['setting'] }.compact },
        'facts' => @facts.transform_values { |f| { 'type' => f[:type] }.merge(f[:push] ? { 'push' => true } : {}) },
        'capabilities' => caps
      }
    end

    # Listen on 127.0.0.1. Port 0 (the default) lets the system choose; the chosen one is announced on
    # the log and written to MOTU_LAB_PORT_FILE when set.
    def listen(port: Integer(ENV.fetch('MOTU_LAB_PORT', '0')))
      server = TCPServer.new('127.0.0.1', port)
      @port = server.addr[1]
      if (file = ENV['MOTU_LAB_PORT_FILE'])
        # motu started this process and ends it with TERM when the run is over: that is not a crash,
        # and a product that logs one (PSDK writes Error.log) should not leave a report behind.
        Signal.trap('TERM') { exit!(0) }
        # Written aside, then renamed: a reader never sees a half-written port.
        File.write("#{file}.partial", @port.to_s)
        File.rename("#{file}.partial", file)
      end
      @log&.puts("motu-lab: #{@product} listening on 127.0.0.1:#{@port}")
      MotuLab.current = self
      Thread.new do
        loop do
          sock = server.accept
          peer = { sock: sock, lock: Mutex.new, watching: {} } # watching: fact => last JSON sent to it
          @peers_lock.synchronize { @peers << peer }
          Thread.new { read_peer(peer) }
        end
      rescue IOError, SystemCallError
        nil
      end
      self
    end

    # The product calls this once per frame, between updates: requests are handled HERE, on its thread.
    def frame
      @queue.pop.then { |peer, msg| handle(peer, msg) } until @queue.empty?
      check_settling
      push_changes
    end

    private

    def read_peer(peer)
      while (line = peer[:sock].gets)
        begin
          msg = JSON.parse(line)
        rescue JSON::ParserError
          next
        end
        @queue << [peer, msg]
      end
    rescue IOError, SystemCallError
      nil
    ensure
      @peers_lock.synchronize { @peers.delete(peer) }
      peer[:sock].close rescue nil
    end

    def send_to(peer, msg)
      peer[:lock].synchronize { peer[:sock].write("#{JSON.generate(msg)}\n") }
    rescue IOError, SystemCallError
      nil
    end

    def at = @frame ? { 'at' => @frame.call } : {}

    def answer(peer, id, body = {}) = send_to(peer, { 'id' => id, 'ok' => true }.merge(at).merge(body))

    def refuse(peer, id, code, message, param = nil)
      error = { 'code' => code, 'message' => message }
      error['param'] = param if param
      send_to(peer, { 'id' => id, 'ok' => false, 'error' => error })
    end

    def handle(peer, msg)
      id = msg['id']
      verb = msg['verb']
      return refuse(peer, id, 'unknown-verb', "\"#{verb}\" is not a protocol verb (#{VERBS.join(', ')})") unless VERBS.include?(verb)

      case verb
      when 'describe' then answer(peer, id, { 'manifest' => manifest })
      when 'enter'
        st = @states[msg['state']] or return refuse(peer, id, 'unknown-state', "no state \"#{msg['state']}\"")
        params = msg['params'] || {}
        errors = Types.check({ 'record' => st[:params] }, params)
        return refuse(peer, id, 'bad-params', errors.join('; ')) unless errors.empty?

        ctx = Settle.new
        st[:enter].call(params, ctx)
        return answer(peer, id) unless ctx.until

        @settling << { peer: peer, id: id, state: msg['state'], until: ctx.until, deadline: now + @settle_deadline }
      when 'fire'
        a = @actions[msg['action']] or return refuse(peer, id, 'unknown-action', "no action \"#{msg['action']}\"")
        params = msg['params'] || {}
        errors = Types.check({ 'record' => a[:params] }, params)
        return refuse(peer, id, 'bad-params', errors.join('; ')) unless errors.empty?

        ctx = Settle.new
        a[:fire].call(params, ctx)
        return answer(peer, id) unless ctx.until

        @settling << { peer: peer, id: id, state: msg['action'], until: ctx.until, deadline: now + @settle_deadline }
      when 'advance'
        return refuse(peer, id, 'missing-capability', 'this product declares no `advance`') unless @advance
        return refuse(peer, id, 'bad-params', 'n: wants a positive int') unless msg['n'].is_a?(Integer) && msg['n'].positive?

        @advance.call(msg['n'])
        answer(peer, id)
      when 'reset'
        return refuse(peer, id, 'missing-capability', 'this product declares no `reset`') unless @reset

        ctx = Settle.new
        @reset.call(ctx)
        return answer(peer, id) unless ctx.until

        @settling << { peer: peer, id: id, state: 'reset', until: ctx.until, deadline: now + @settle_deadline }
      when 'read'
        f = @facts[msg['fact']] or return refuse(peer, id, 'unknown-fact', "no fact \"#{msg['fact']}\"")
        answer(peer, id, { 'value' => f[:read].call })
      when 'subscribe'
        f = @facts[msg['fact']] or return refuse(peer, id, 'unknown-fact', "no fact \"#{msg['fact']}\"")
        peer[:watching][msg['fact']] = JSON.generate(f[:read].call)
        answer(peer, id)
      when 'unsubscribe'
        peer[:watching].delete(msg['fact'])
        answer(peer, id)
      end
    rescue Refuse => e
      refuse(peer, id, 'refused', e.message, e.param)
    rescue StandardError, ScriptError => e
      refuse(peer, id, 'failed', "#{verb} threw: #{e.class}: #{e.message}")
    end

    def check_settling
      @settling.dup.each do |s|
        done = begin
          s[:until].call
        rescue Refuse => e # what the product finds out only once it runs: a refusal all the same
          @settling.delete(s)
          refuse(s[:peer], s[:id], 'refused', e.message, e.param)
          next
        rescue StandardError => e
          @settling.delete(s)
          refuse(s[:peer], s[:id], 'failed', "settled check threw: #{e.class}: #{e.message}")
          next
        end
        if done
          @settling.delete(s)
          answer(s[:peer], s[:id])
        elsif now > s[:deadline]
          @settling.delete(s)
          refuse(s[:peer], s[:id], 'unsettled', "\"#{s[:state]}\" did not settle within #{@settle_deadline}s")
        end
      end
    end

    def push_changes
      peers = @peers_lock.synchronize { @peers.dup }
      peers.flat_map { |p| p[:watching].keys }.uniq.each do |name|
        value = @facts[name][:read].call
        json = JSON.generate(value)
        peers.each do |p|
          next if p[:watching].fetch(name, json) == json

          p[:watching][name] = json
          send_to(p, { 'event' => 'fact', 'fact' => name, 'value' => value }.merge(at))
        end
      rescue StandardError
        next
      end
    end

    def now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  end

  # What a state's handler is given: `settled { … }` names the condition its answer waits for.
  class Settle
    attr_reader :until

    def settled(&blk)
      @until = blk
    end
  end
end
