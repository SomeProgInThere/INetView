// Sample RTL hierarchy referenced by samples/soc_hierarchy.json for source cross-probing.
module alu (
    input  wire [7:0] a,
    input  wire [7:0] b,
    input  wire       op_sel,
    output wire [7:0] y,
    output wire       zero
);
    wire [7:0] sum = a + b;
    wire [7:0] xored = a ^ b;
    assign y = op_sel ? xored : sum;
    assign zero = (y == 8'h00);
endmodule

module regfile (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       we,
    input  wire [7:0] d_in,
    output reg  [7:0] q_out
);
    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) q_out <= 8'h00;
        else if (we) q_out <= d_in;
    end
endmodule

module cpu_core (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       op_sel,
    input  wire       we,
    input  wire [7:0] ext_in,
    output wire [7:0] acc_out,
    output wire       zero_flag
);
    wire [7:0] alu_y;
    alu u_alu (
        .a(acc_out),
        .b(ext_in),
        .op_sel(op_sel),
        .y(alu_y),
        .zero(zero_flag)
    );
    regfile u_regfile (
        .clk(clk),
        .rst_n(rst_n),
        .we(we),
        .d_in(alu_y),
        .q_out(acc_out)
    );
endmodule

module uart_tx (
    input  wire       clk,
    input  wire       rst_n,
    input  wire [7:0] tx_data,
    input  wire       tx_en,
    output wire       tx_pin
);
    wire parity = ^tx_data;
    reg  shift_bit;
    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) shift_bit <= 1'b1;
        else if (tx_en) shift_bit <= parity;
    end
    assign tx_pin = shift_bit;
endmodule

module top (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       op_sel,
    input  wire       we,
    input  wire [7:0] ext_in,
    output wire [7:0] acc_out,
    output wire       tx_pin,
    output wire       zero_flag
);
    cpu_core u_cpu (
        .clk(clk),
        .rst_n(rst_n),
        .op_sel(op_sel),
        .we(we),
        .ext_in(ext_in),
        .acc_out(acc_out),
        .zero_flag(zero_flag)
    );
    uart_tx u_uart (
        .clk(clk),
        .rst_n(rst_n),
        .tx_data(acc_out),
        .tx_en(we),
        .tx_pin(tx_pin)
    );
endmodule
