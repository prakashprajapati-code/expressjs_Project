class Calculator  {
    constructor()
    {
        this.value = 0;
        this.result = []
        this.default = 0
    }

    add(number = this.default)
    {
        this.result.push(`${this.value} + ${number} = ${this.value + number} `) 
        this.value =  this.value + number
        return this;
    }
    multiply(number = this.default)
    {
        this.result.push(`${this.value} * ${number} = ${this.value * number} `) 
        this.value =  this.value * number
        return this;
    }
    divide(number = 1)
    {
        this.result.push(`${this.value} / ${number} = ${this.value / number} `) 
        this.value =  this.value / number
        return this;
    }
    show()
    {
        return {Value : this.value , Result : this.result.join('|| ')}
    }
}

const values = new Calculator()
const values2 =  new Calculator()


let data = values.divide().add(2).multiply(20).show()

 console.log(data)
